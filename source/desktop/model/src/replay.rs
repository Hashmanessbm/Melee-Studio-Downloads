// SPDX-License-Identifier: GPL-3.0-or-later
//! Replay-specific posing over the validated melee-dat and dat-parser inputs.
//! An animation viewer can play a character walking across empty space, but
//! Slippi has already recorded that movement, collisions and any knockback.
use dat_parser::DatFile;
use dat_parser::descriptor::DescriptorReader;
use dat_parser::hsd::animation::aobj_flags;
use dat_parser::hsd::draw::{
    HsdDrawEvaluationPolicy, HsdEvaluatedDrawWork, HsdJointConstraint, HsdRootPose,
};
use dat_parser::hsd::scene::{HsdJointIndex, HsdScene, HsdSceneRoot, HsdTransform};
use dat_parser::math::Mat4;
use dat_parser::hsd::source::HsdSource;
use melee_dat::fighter::animation::{
    AttachedFighterAnimation, FighterAnimationBinding, FighterAnimationBindingError,
    FighterAnimationFiles, bind_nana_fighter_animation, bind_same_kind_fighter_animation,
};
use melee_dat::fighter::parts::{FighterModelParts, default_selections, wait1_script_selections};
use melee_dat::{
    CostumeIndex, FighterAttachOutcome, FighterKind, MeleeModel, MeleeReferenceCatalog,
    MeleeReferenceStore,
};
use std::f32::consts::FRAC_PI_2;

// Fighter_WaitAnimData.x10: ft/types.h Fighter_x594 (PowerPC bit numbering).
// These are distinct from the flags on an animation's FigaTree.
const LOCOMOTION: u32 = 1 << 31;
const LOOP: u32 = 1 << 30;
const SECONDARY: u32 = 1 << 26;
const CACHE_SIZE: usize = 4;
pub const MAX_BLEND: f32 = 12.;

#[derive(Clone, Copy)]
pub struct Transition {
    pub from: usize,
    pub frame: f32,
    pub age: f32,
}

struct Skeleton {
    root: usize,
    root_scale: [f32; 3],
    scale_receiver: usize,
    translation: usize,
    secondary: Option<usize>,
}

impl Skeleton {
    // ftAnim_8006E9B4 and ftAnim_8006E054 consume displacement on TransN
    // ONLY when the motion requests it. Ordinary moves can and do translate
    // the torso relative to the ECB. Keep that offset and all hip rotations.
    fn anchor(&self, local: &mut [HsdTransform], flags: u32, direction: i32) {
        local[0] = HsdTransform {
            scale: self.root_scale,
            rotation: [0., if direction < 0 { -FRAC_PI_2 } else { FRAC_PI_2 }, 0.],
            translation: [0.; 3],
        };
        if flags & LOCOMOTION == 0 {
            return;
        }
        let trans = self.translation;
        let mut remaining = [0.; 3];
        // In a two-track move, part 0x35 drives the world position and
        // only the scaled difference between the tracks remains on TransN.
        if flags & SECONDARY != 0
            && let Some(other) = self.secondary
        {
            for (i, out) in remaining.iter_mut().enumerate() {
                *out = (local[trans].translation[i] - local[other].translation[i])
                    * self.root_scale[1];
            }
            local[other].translation = [0.; 3];
        }
        local[trans].translation = remaining;
    }

    fn blend(&self, target: &mut [HsdTransform], previous: &[HsdTransform], t: f32) {
        for (i, (to, from)) in target.iter_mut().zip(previous).enumerate() {
            // ftAnim_8006FE9C copies the displacement receivers directly.
            if i == 0 || i == self.translation || self.secondary == Some(i) {
                continue;
            }
            for axis in 0..3 {
                to.translation[axis] = from.translation[axis] * (1. - t) + to.translation[axis] * t;
                to.scale[axis] = from.scale[axis] * (1. - t) + to.scale[axis] * t;
            }
            if to.rotation != from.rotation {
                to.rotation = rotation_blend(from.rotation, to.rotation, t);
            }
        }
    }
}

// Match lb_8000C490's shortest-arc quaternion interpolation. HSD poses here
// store local Euler angles and compose Rz * Ry * Rx, including at gimbal lock.
fn quaternion([x, y, z]: [f32; 3]) -> [f32; 4] {
    let (a, b) = (0.5 * x).sin_cos();
    let (c, d) = (0.5 * y).sin_cos();
    let (e, f) = (0.5 * z).sin_cos();
    [
        a * d * f - b * c * e,
        b * c * f + a * d * e,
        b * d * e - a * c * f,
        b * d * f + a * c * e,
    ]
}

fn rotation_blend(from: [f32; 3], to: [f32; 3], t: f32) -> [f32; 3] {
    let a = quaternion(from);
    let mut b = quaternion(to);
    let mut dot: f32 = a.iter().zip(b).map(|(x, y)| x * y).sum();
    if dot < 0. {
        b = b.map(|x| -x);
        dot = -dot;
    }
    let (u, v) = if dot > 0.9995 {
        (1. - t, t)
    } else {
        let theta = dot.acos();
        ((theta * (1. - t)).sin(), (theta * t).sin())
    };
    let q: [f32; 4] = std::array::from_fn(|i| u * a[i] + v * b[i]);
    let norm = q.iter().map(|x| x * x).sum::<f32>().sqrt();
    let [x, y, z, w] = q.map(|x| x / norm);
    let s = 2. * (w * y - z * x);
    if s.abs() > 0.9999999 {
        [0., FRAC_PI_2.copysign(s), 2. * z.atan2(w)]
    } else {
        [
            (2. * (w * x + y * z)).atan2(1. - 2. * (x * x + y * y)),
            s.asin(),
            (2. * (w * z + x * y)).atan2(1. - 2. * (y * y + z * z)),
        ]
    }
}

fn blend_weight(duration: u8, age: f32) -> Option<f32> {
    let n = f32::from(duration);
    (n <= MAX_BLEND && n > 1. && age >= 0. && age + 1. < n).then(|| (age + 1.) / n)
}

fn animation_time(frame: f32, end: f32, looping: bool) -> f32 {
    if end <= 0. || frame <= 0. {
        0.
    } else if looping {
        frame % end
    } else {
        frame.min(end)
    }
}

// Donkey Kong's loose tie extends past his face in Wait1 and below
// the floor in EscapeF, jump squat and two landing poses. Slippi supplies no
// cloth state. Approximate the drape in these poses by aiming one
// hinge toward the lower torso. Keep the mesh, link lengths and bends.
fn tie_drape(
    kind: FighterKind,
    motion: usize,
    root: &HsdSceneRoot,
    pose: &[HsdTransform],
) -> Option<HsdJointConstraint> {
    const HIP: usize = 4;
    const DONKEY_KONG: u8 = 3;
    if kind.index() != DONKEY_KONG {
        return None;
    }
    // In crouched poses the knot can reach the ground, so pivot
    // at the collar. Elsewhere only the strip below the knot moves.
    // Joint numbers use the verified PlDkNr costume's depth-first order.
    let (hinge, parent) = match motion {
        15 | 36 | 75 => (66, 26),
        2 | 42 => (67, 66),
        _ => return None,
    };
    if root.joints.get(hinge)?.parent != Some(HsdJointIndex(parent)) {
        return None;
    }
    let world = |mut i: usize| {
        let mut m = Mat4::identity();
        loop {
            let t = *pose.get(i)?;
            m = Mat4::from_srt(t.scale, t.rotation, t.translation).mul(&m);
            let Some(parent) = root.joints.get(i)?.parent else {
                return Some(m);
            };
            if parent.0 >= i {
                return None;
            }
            i = parent.0;
        }
    };
    let hip = world(HIP)?.0[3];
    let strip = world(hinge)?;
    let [x, y, z, _] = strip.0[3];
    // Below the knot, aim halfway between pelvis and floor. The longer
    // collar chain curls back up, so aim it at the floor two thirds of
    // the way from the collar to the pelvis.
    // Derive the direction from this pose alone, even on a reverse seek.
    let along = if hinge == 66 {
        unit([hip[0] - x, -1.5 * y, hip[2] - z])?
    } else {
        unit([hip[0] - x, hip[1] * 0.5 - y, hip[2] - z])?
    };
    let width = strip.0[0];
    let normal = unit(cross(along, [width[0], width[1], width[2]]))?;
    let mut target = strip;
    for (axis, v) in [cross(normal, along), normal, along].iter().enumerate() {
        target.0[axis][..3].copy_from_slice(v);
    }
    Some(HsdJointConstraint {
        joint: HsdJointIndex(hinge),
        target,
        position: false,
        orientation: true,
    })
}

fn unit(v: [f32; 3]) -> Option<[f32; 3]> {
    let len = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    (len > 1e-5).then(|| v.map(|x| x / len))
}

fn cross([a, b, c]: [f32; 3], [x, y, z]: [f32; 3]) -> [f32; 3] {
    [b * z - c * y, c * x - a * z, a * y - b * x]
}

struct Motion {
    index: usize,
    binding: FighterAnimationBinding,
    animation: AttachedFighterAnimation,
    last: Option<f32>,
}

struct Archive {
    kind: FighterKind,
    count: usize,
    common: DatFile,
    data: DatFile,
    popo: Option<DatFile>,
    aj: Vec<u8>,
    blend: Vec<u8>,
}

// ftData.x10 is an array of two-byte records, one per motion. Explicit
// runtime overrides are not part of a replay; unknown amounts never blend.
fn blend_table(data: &DatFile, count: usize) -> Option<Vec<u8>> {
    let base = data
        .roots
        .iter()
        .find(|r| r.name.starts_with("ftData"))?
        .data_offset;
    let start = DescriptorReader::new(data, "ftData", base)
        .pointer("blend", 0x10)
        .ok()??;
    let bytes = DescriptorReader::new(data, "blend", start)
        .bytes(0, count.checked_mul(2)?)
        .ok()?;
    Some(bytes.chunks_exact(2).map(|v| v[0]).collect())
}

// A turn or forward roll may specify a runtime blend part even though its
// FigaTree supplies a complete costume pose. Replays do not carry the live
// blend controller. For these three motions only, request the full tracks
// on a private descriptor copy. The original fighter data stays immutable.
// The binder must still validate the source kind, auxiliary flags, symbol,
// archive extent and one count per physical receiver, including empty tracks.
fn replay_tracks(data: &DatFile, index: usize, flags: u32) -> Option<DatFile> {
    if !matches!(index, 10 | 11 | 42) || !matches!(flags & 0x1c0, 0x80 | 0xc0 | 0x100) {
        return None;
    }
    let root = data.roots.iter().find(|r| r.name.starts_with("ftData"))?;
    let table = DescriptorReader::new(data, "ftData", root.data_offset)
        .pointer("animations", 0x0c)
        .ok()??;
    let field = (table as usize).checked_add(index * 0x18 + 0x10)?;
    let mut copy = data.clone();
    let word = copy.data.get_mut(field..field.checked_add(4)?)?;
    if word != flags.to_be_bytes() {
        return None;
    }
    word.copy_from_slice(&(flags & !0x1c0).to_be_bytes());
    Some(copy)
}

impl Archive {
    fn bind(&self, scene: &HsdScene, root: usize, index: usize) -> Option<Motion> {
        let files = FighterAnimationFiles {
            fighter: &self.data,
            common: &self.common,
            aj: &self.aj,
            root: scene.roots.get(root)?,
            animation_count: self.count,
        };
        let bind = |inputs: &FighterAnimationFiles<'_>| match self.popo.as_ref() {
            Some(popo) => bind_nana_fighter_animation(inputs, popo, self.count, index),
            None => bind_same_kind_fighter_animation(inputs, self.kind, index),
        };
        let binding = match bind(&files) {
            Ok(binding) => binding,
            Err(FighterAnimationBindingError::PartialAnimation(flags)) => {
                let tracks = replay_tracks(&self.data, index, flags)?;
                let mut full = bind(&FighterAnimationFiles {
                    fighter: &tracks,
                    ..files
                })
                .ok()?;
                let suffix = match index {
                    10 => "_ACTION_Turn_figatree",
                    11 => "_ACTION_TurnRun_figatree",
                    42 => "_ACTION_EscapeF_figatree",
                    _ => return None,
                };
                if !full.animation_symbol.ends_with(suffix) {
                    return None;
                }
                full.packed_flags = flags;
                full
            }
            Err(_) => return None,
        };
        let animation =
            AttachedFighterAnimation::from_binding(scene, root, &self.aj, &binding).ok()?;
        Some(Motion {
            index,
            binding,
            animation,
            last: None,
        })
    }
}

impl Motion {
    fn sample(
        &mut self,
        scene: &HsdScene,
        rig: &Skeleton,
        aj: &[u8],
        frame: f32,
    ) -> Option<HsdRootPose<'_>> {
        let looping =
            self.binding.packed_flags & LOOP != 0 || self.animation.flags() & aobj_flags::LOOP != 0;
        let frame = animation_time(frame, self.animation.end_frame(), looping);
        if self.last == Some(frame) {
            return self.animation.pose().pose().ok();
        }
        // request() restarts the stream but retains delayed transforms and
        // hidden flags. Restore the complete attachment on rewind, including
        // loops or a second player sampling an earlier frame of the same move.
        if self.last.is_some_and(|last| frame < last) {
            self.animation =
                AttachedFighterAnimation::from_binding(scene, rig.root, aj, &self.binding).ok()?;
        }
        let pose = self.animation.pose_mut();
        pose.set_looping(looping);
        pose.request(frame).ok()?;
        let i = rig.scale_receiver;
        let mut receiver = scene.roots.get(rig.root)?.joints.get(i)?.local;
        receiver.scale = [1. / rig.root_scale[1]; 3];
        pose.set_local_transform(HsdJointIndex(i), receiver).ok()?;
        pose.advance().ok()?;
        self.last = Some(frame);
        pose.pose().ok()
    }
}

pub struct ReplayRig {
    source: HsdSource,
    rig: Skeleton,
    archive: Archive,
    motions: Vec<Motion>,
    unavailable: Vec<bool>,
    transforms: Vec<HsdTransform>,
    hidden: Vec<bool>,
    pub flags: u32,
}

impl ReplayRig {
    pub fn open(costume: &[u8], mut files: Vec<Vec<u8>>, kind: u32) -> Result<Self, i32> {
        let policy = HsdDrawEvaluationPolicy::MELEE_FIGHTER;
        let catalog = MeleeReferenceCatalog::checked_in();
        // Keep the library's original reference hash checks and its verified
        // idle binding, logical part map and hierarchy checks. The pose
        // viewer does not expose joint edits, so keep just the verified
        // metadata, then open a draw source for our per-frame pose.
        let (id, count, rig) = {
            let model = MeleeModel::open(costume, policy).map_err(|_| -1)?;
            let inputs = catalog.idle_reference_assets(model.scene()).ok_or(-2)?;
            // JS submits [common, data, motion archive, Popo data?].
            if files.len() != inputs.len() || files.len() < 3 {
                return Err(-2);
            }
            files.swap(0, 1);
            if files
                .iter()
                .zip(inputs)
                .any(|(data, spec)| data.len() != spec.byte_length)
            {
                return Err(-2);
            }
            let refs = MeleeReferenceStore::from_bytes(catalog, files.iter().cloned());
            let (model, outcome) = model.attach_fighter(catalog, &refs);
            if !matches!(outcome, FighterAttachOutcome::Attached) {
                return Err(-2);
            }
            let fighter = model.fighter().ok_or(-2)?;
            if u32::from(fighter.fighter().index()) != kind {
                return Err(-3);
            }
            let (root, trans) = fighter.part_joint(1).ok_or(-2)?;
            let secondary = fighter.part_joint(0x35).map(|(_, j)| j.0);
            let table: serde_json::Value =
                serde_json::from_str(melee_dat::catalog::CATALOG_JSON).map_err(|_| -2)?;
            let init = &table["rosterIdleProfiles"]
                .as_array()
                .ok_or(-2)?
                .iter()
                .find(|e| e["fighterKind"] == kind)
                .ok_or(-2)?["initialization"];
            let rig = Skeleton {
                root,
                root_scale: serde_json::from_value(init["rootScale"].clone()).map_err(|_| -2)?,
                scale_receiver: init["scaleReceiverIndex"].as_u64().ok_or(-2)? as usize,
                translation: trans.0,
                secondary,
            };
            (fighter.fighter(), fighter.animations().len(), rig)
        };
        let data = DatFile::parse(&files[0]).map_err(|_| -2)?;
        let common = DatFile::parse(&files[1]).map_err(|_| -2)?;
        let popo = files
            .get(3)
            .map(|d| DatFile::parse(d))
            .transpose()
            .map_err(|_| -2)?;
        let blend = blend_table(&data, count).unwrap_or_default();
        let mut source = HsdSource::from_dat(costume, policy).map_err(|_| -1)?;
        // Neutral costume is the only costume admitted by the desktop service.
        let root = &source.scene.roots[rig.root];
        let objects: Vec<_> = root
            .joints
            .iter()
            .flat_map(|j| j.display_objects.iter().map(|d| d.source_id))
            .collect();
        let parts = FighterModelParts::load(&data, id, CostumeIndex(0)).map_err(|_| -2)?;
        let mut selections = default_selections(id, CostumeIndex(0), parts.model_count());
        for &(i, choice) in wait1_script_selections(id) {
            if let Some(v) = selections.get_mut(i) {
                *v = choice;
            }
        }
        let visible = parts
            .main_pass_visibility(&selections, objects.len())
            .map_err(|_| -2)?;
        let hidden: Vec<_> = objects
            .into_iter()
            .zip(visible)
            .filter_map(|(d, on)| (!on).then_some(d))
            .collect();
        source
            .evaluator
            .set_hidden_display_objects(rig.root, &hidden)
            .map_err(|_| -2)?;
        let archive = Archive {
            kind: id,
            count,
            common,
            data,
            popo,
            aj: std::mem::take(&mut files[2]),
            blend,
        };
        Ok(Self {
            source,
            rig,
            archive,
            motions: Vec::new(),
            unavailable: vec![false; count],
            transforms: Vec::new(),
            hidden: Vec::new(),
            flags: 0,
        })
    }

    // Small per-rig working set. A ditto or mirror can use two unrelated
    // motions without decoding both DATs on every displayed frame.
    fn motion(&mut self, index: usize) -> Option<usize> {
        if *self.unavailable.get(index)? {
            return None;
        }
        if let Some(i) = self.motions.iter().position(|m| m.index == index) {
            self.motions[i..].rotate_left(1);
        } else if let Some(m) = self.archive.bind(&self.source.scene, self.rig.root, index) {
            if self.motions.len() == CACHE_SIZE {
                self.motions.remove(0);
            }
            self.motions.push(m);
        } else {
            self.unavailable[index] = true;
            return None;
        }
        Some(self.motions.len() - 1)
    }

    fn sample(&mut self, index: usize, frame: f32) -> Option<()> {
        let i = self.motion(index)?;
        let motion = &mut self.motions[i];
        self.flags = motion.binding.packed_flags;
        let Some(pose) = motion.sample(&self.source.scene, &self.rig, &self.archive.aj, frame)
        else {
            // A failed HSD lifecycle cannot be reused.
            self.motions.remove(i);
            return None;
        };
        self.transforms.clear();
        self.transforms.extend_from_slice(pose.transforms);
        self.hidden.clear();
        self.hidden.extend_from_slice(pose.hidden_joints?);
        Some(())
    }

    pub fn evaluate(
        &mut self,
        anim: usize,
        alternative: usize,
        frame: f32,
        direction: i32,
        transition: Option<Transition>,
    ) -> Option<(usize, &HsdScene, &HsdEvaluatedDrawWork)> {
        let index = [anim, alternative, 2]
            .into_iter()
            .find(|&index| self.sample(index, frame).is_some())?;
        self.rig.anchor(&mut self.transforms, self.flags, direction);
        if let Some(old) = transition
            && old.from != index
            && let Some(&duration) = self.archive.blend.get(index)
            && let Some(t) = blend_weight(duration, old.age)
            && let Some(i) = self.motion(old.from)
        {
            if let Some(pose) =
                self.motions[i].sample(&self.source.scene, &self.rig, &self.archive.aj, old.frame)
            {
                self.rig.blend(&mut self.transforms, pose.transforms, t);
            } else {
                self.motions.remove(i);
            }
        }
        let tie = tie_drape(
            self.archive.kind,
            index,
            self.source.scene.roots.get(self.rig.root)?,
            &self.transforms,
        );
        let pose = HsdRootPose {
            root_index: self.rig.root,
            transforms: &self.transforms,
            hidden_joints: Some(&self.hidden),
            constraints: tie.as_slice(),
        };
        let work = self
            .source
            .evaluator
            .evaluate(&self.source.scene, &[pose])
            .ok()?;
        Some((index, &self.source.scene, work))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use dat_parser::hsd::scene::{HsdJoint, HsdSceneRoot, JObjId};
    use dat_parser::math::Mat4;
    use std::f32::consts::PI;

    fn skeleton() -> Skeleton {
        Skeleton {
            root: 0,
            root_scale: [1.25; 3],
            scale_receiver: 3,
            translation: 1,
            secondary: Some(2),
        }
    }
    fn local() -> HsdTransform {
        HsdTransform {
            scale: [1.; 3],
            rotation: [0.; 3],
            translation: [0.; 3],
        }
    }

    #[test]
    fn tie_constraint_is_local_to_dk_ground_poses_and_reproducible_on_seek() {
        let mut root = HsdSceneRoot {
            source_id: JObjId(0),
            name: None,
            joints: (0..68)
                .map(|i| HsdJoint {
                    source_id: JObjId(i),
                    parent: (i > 0).then_some(HsdJointIndex(0)),
                    children: vec![],
                    flags: 0,
                    local: local(),
                    inverse_bind_transform: None,
                    display_objects: vec![],
                })
                .collect(),
        };
        root.joints[66].parent = Some(HsdJointIndex(26));
        root.joints[67].parent = Some(HsdJointIndex(66));
        let mut pose = vec![local(); 68];
        pose[4].translation = [0., 8., 0.];
        pose[66].translation = [0., 6., 4.];
        pose[67].translation = [0., -4., 1.];
        let dk = FighterKind::new(3).unwrap();
        let roll = tie_drape(dk, 42, &root, &pose).unwrap();
        assert_eq!(roll.joint, HsdJointIndex(67));
        assert!(!roll.position && roll.orientation);
        assert_eq!(roll.target.0[3], [0., 2., 5., 1.]);
        assert!(roll.target.0[2][1] > 0.);
        let squat = tie_drape(dk, 15, &root, &pose).unwrap();
        assert_eq!(squat.joint, HsdJointIndex(66));
        assert_eq!(tie_drape(dk, 36, &root, &pose).unwrap().joint, squat.joint);
        assert_eq!(tie_drape(dk, 42, &root, &pose).unwrap().target.0, roll.target.0);
        assert_eq!(tie_drape(dk, 75, &root, &pose).unwrap().joint, squat.joint);
        assert!(tie_drape(dk, 43, &root, &pose).is_none());
        assert!(tie_drape(FighterKind::new(2).unwrap(), 42, &root, &pose).is_none());
        assert!(tie_drape(dk, 2, &root, &pose[..66]).is_none());
        root.joints[66].parent = Some(HsdJointIndex(67));
        assert!(tie_drape(dk, 2, &root, &pose).is_none());
    }

    #[test]
    fn walking_and_rolling_do_not_move_twice() {
        let rig = skeleton();
        for facing in [-1, 1] {
            for i in 0..90 {
                let mut bones = [local(); 4];
                bones[1].translation = [0., i as f32 * 0.25, i as f32];
                bones[1].rotation[1] = 0.3;
                bones[3].translation[2] = 4.;
                rig.anchor(&mut bones, LOCOMOTION, facing);
                let matrix =
                    Mat4::from_srt(bones[0].scale, bones[0].rotation, bones[0].translation);
                assert_eq!(matrix.transform_point(bones[1].translation), [0.; 3]);
                assert_eq!(bones[1].rotation[1], 0.3);
                assert_eq!(
                    matrix.transform_point(bones[3].translation)[0],
                    5. * facing as f32
                );
            }
        }
    }
    #[test]
    fn preserve_body_offsets_and_subtract_only_the_secondary_track() {
        let mut bones = [local(); 4];
        bones[1].translation = [2., 6., -40.];
        bones[2].translation = [2., 2., -44.];
        let rig = skeleton();
        rig.anchor(&mut bones, 0, 1);
        assert_eq!(bones[1].translation, [2., 6., -40.]);
        rig.anchor(&mut bones, LOCOMOTION | SECONDARY, 1);
        assert_eq!(bones[1].translation, [0., 5., 5.]);
        assert_eq!(bones[2].translation, [0.; 3]);
    }
    #[test]
    fn blend_with_short_arc_without_moving_origin_or_displacement_receivers() {
        let mut first = [local(); 4];
        let mut next = [local(); 4];
        for f in &mut first {
            f.translation[1] = 7.;
        }
        first[3].rotation[1] = PI - 0.12;
        next[3].rotation[1] = -PI + 0.12;
        next[3].translation[1] = 5.;
        skeleton().blend(&mut next, &first, 0.5);
        assert_eq!(next[3].translation[1], 6.);
        assert!(next[..3].iter().all(|t| t.translation == [0.; 3]));
        let world =
            Mat4::from_srt([1.; 3], next[3].rotation, [0.; 3]).transform_point([0., 0., 1.]);
        assert!((world[2] + 1.).abs() < 1e-5);
    }
    #[test]
    fn loops_preserve_subframes_and_only_blend_during_the_entry() {
        assert_eq!(animation_time(31.25, 10., true), 1.25);
        assert_eq!(animation_time(30., 10., true), 0.);
        assert_eq!(animation_time(30., 10., false), 10.);
        assert_eq!(animation_time(20., 0., true), 0.);
        assert_eq!(blend_weight(4, 0.), Some(0.25));
        assert_eq!(blend_weight(4, 2.), Some(0.75));
        for (d, a) in [(4, 3.), (4, -1.), (4, f32::NAN), (0, 0.), (255, 0.)] {
            assert_eq!(blend_weight(d, a), None);
        }
    }
    fn put(b: &mut [u8], i: usize, n: u32) {
        b[i..i + 4].copy_from_slice(&n.to_be_bytes());
    }
    // Entirely synthetic mini-DAT with one public root. No disc data.
    fn synthetic(data: &[u8], relocations: &[u32], name: &str) -> Vec<u8> {
        let size = 32 + data.len() + relocations.len() * 4 + 8 + name.len() + 1;
        let mut raw = vec![0; 32];
        for n in [size, data.len(), relocations.len(), 1]
            .into_iter()
            .enumerate()
        {
            put(&mut raw, 4 * n.0, n.1 as u32);
        }
        raw.extend_from_slice(data);
        for &p in relocations {
            raw.extend_from_slice(&p.to_be_bytes());
        }
        raw.extend_from_slice(&[0; 8]);
        raw.extend_from_slice(name.as_bytes());
        raw.push(0);
        raw
    }
    #[test]
    fn turn_and_roll_tracks_keep_original_flags_and_locomotion() {
        for (id, part) in [
            (10, 0x80),
            (10, 0x100),
            (11, 0x80),
            (42, 0x80),
            (42, 0xc0),
            (42, 0x100),
        ] {
            let mut data = [0u8; 24 + 44 * 24];
            let at = 24 + id * 24 + 16;
            let flags = LOCOMOTION | part | 3;
            put(&mut data, 12, 24);
            put(&mut data, at, flags);
            let dat = DatFile::parse(&synthetic(&data, &[12], "ftDataFixture")).unwrap();
            let copy = replay_tracks(&dat, id, flags).unwrap();
            assert_eq!(dat.data, data);
            put(&mut data, at, LOCOMOTION | 3);
            assert_eq!(copy.data, data);
            assert!(replay_tracks(&dat, id, flags ^ 1).is_none());
            assert!(replay_tracks(&dat, 43, flags).is_none());
            assert!(replay_tracks(&dat, 42, 0x40).is_none());
        }
    }

    #[test]
    fn read_two_byte_blend_entries_by_motion_id() {
        let mut bytes = [0u8; 32];
        put(&mut bytes, 16, 24);
        bytes[24..].copy_from_slice(&[2, 255, 8, 55, 4, 0, 0, 1]);
        let dat = DatFile::parse(&synthetic(&bytes, &[16], "ftDataFixture")).unwrap();
        assert_eq!(blend_table(&dat, 4), Some(vec![2, 8, 4, 0]));
        assert_eq!(blend_table(&dat, 5), None);
    }
    #[test]
    fn backward_seeks_and_same_kind_players_reset_delayed_pose_and_visibility() {
        let mut data = [0u8; 68];
        put(&mut data, 0, 1);
        put(&mut data, 8, 12f32.to_bits());
        put(&mut data, 12, 20);
        put(&mut data, 16, 28);
        data[20..23].copy_from_slice(&[0, 2, 255]);
        for (start, channel, raw, offset) in [(28, 6, 9, 56), (40, 11, 0, 60)] {
            data[start..start + 8].copy_from_slice(&[0, 2, 255, 254, channel, 128, 128, 0]);
            put(&mut data, start + 8, offset as u32);
            data[offset..offset + 2].copy_from_slice(&[6, raw]);
        }
        let aj = synthetic(&data, &[12, 16, 36, 48], "syntheticMotion");
        let id = JObjId(4);
        let child = JObjId(8);
        let joint = |source_id, parent, children| HsdJoint {
            source_id,
            parent,
            children,
            flags: 0,
            local: local(),
            inverse_bind_transform: None,
            display_objects: vec![],
        };
        let scene = HsdScene {
            textures: vec![],
            roots: vec![HsdSceneRoot {
                source_id: id,
                name: None,
                joints: vec![
                    joint(id, None, vec![HsdJointIndex(1)]),
                    joint(child, Some(HsdJointIndex(0)), vec![]),
                ],
            }],
        };
        let binding = FighterAnimationBinding {
            archive_range: 0..aj.len(),
            animation_symbol: "syntheticMotion".into(),
            packed_flags: LOOP,
            receivers: vec![id, child],
        };
        let animation = AttachedFighterAnimation::from_binding(&scene, 0, &aj, &binding).unwrap();
        let mut motion = Motion {
            index: 2,
            binding,
            animation,
            last: None,
        };
        let rig = Skeleton {
            scale_receiver: 1,
            secondary: None,
            ..skeleton()
        };
        for frame in [0., 2., 8., 0., 3., 1., 1., 5., 12., 14., 12.] {
            let out = motion.sample(&scene, &rig, &aj, frame).unwrap();
            let active = frame % 12. >= 2.;
            assert_eq!(
                out.transforms[1].translation[1],
                if active { 9. } else { 0. }
            );
            assert_eq!(out.hidden_joints.unwrap()[1], active);
        }
    }

    // This synthetic three-joint rig carries a square on a linear 12-frame
    // motion. Replaying it with and without world displacement must pin
    // the silhouette or preserve local movement, respectively.
    #[test]
    fn rendered_geometry_respects_motion_flags_across_loops_and_seeks() {
        use dat_parser::gx::vertex::{DecodedPrimitive, DecodedVertex};
        use dat_parser::hsd::draw::{HsdDrawWorkEvaluator, HsdDrawWorkLimits};
        use dat_parser::hsd::scene::{
            DObjId, HsdDisplayObject, HsdPolygon, HsdPolygonBinding, PObjId,
        };
        let mut data = [0u8; 96];
        put(&mut data, 0, 1);
        put(&mut data, 8, 12f32.to_bits());
        put(&mut data, 12, 20);
        put(&mut data, 16, 28);
        data[20..24].copy_from_slice(&[0, 1, 0, 255]);
        data[28..36].copy_from_slice(&[0, 4, 0, 0, 7, 128, 128, 0]);
        put(&mut data, 36, 56);
        data[56..60].copy_from_slice(&[0x12, 0, 12, 12]);
        let aj = synthetic(&data, &[12, 16, 36], "tinyMotion");
        let id = JObjId(0x40);
        let trans = JObjId(0x50);
        let hip = JObjId(0x60);
        let joint = |source_id, parent, children| HsdJoint {
            source_id,
            parent,
            children,
            flags: 0,
            local: local(),
            inverse_bind_transform: None,
            display_objects: vec![],
        };
        let mut hipj = joint(hip, Some(HsdJointIndex(1)), vec![]);
        hipj.display_objects.push(HsdDisplayObject {
            source_id: DObjId(0x200),
            material: None,
            polygons: vec![HsdPolygon {
                source_id: PObjId(0x300),
                flags: 0,
                attributes: vec![],
                primitive_groups: vec![],
                binding: HsdPolygonBinding::Rigid { joint: None },
                decoded: DecodedPrimitive {
                    vertices: [[0., 0., 1.], [0., 0., 3.], [0., 2., 3.], [0., 2., 1.]]
                        .into_iter()
                        .map(|position| DecodedVertex {
                            position,
                            normal: [1., 0., 0.],
                            ..Default::default()
                        })
                        .collect(),
                    triangles: vec![[0, 1, 2], [0, 2, 3]],
                },
            }],
        });
        let scene = HsdScene {
            textures: vec![],
            roots: vec![HsdSceneRoot {
                source_id: id,
                name: None,
                joints: vec![
                    joint(id, None, vec![HsdJointIndex(1)]),
                    joint(trans, Some(HsdJointIndex(0)), vec![HsdJointIndex(2)]),
                    hipj,
                ],
            }],
        };
        let policy = HsdDrawEvaluationPolicy::MELEE_FIGHTER;
        let evaluator =
            HsdDrawWorkEvaluator::prepare_with_limits(&scene, policy, HsdDrawWorkLimits::default())
                .unwrap();
        let binding = FighterAnimationBinding {
            archive_range: 0..aj.len(),
            animation_symbol: "tinyMotion".into(),
            packed_flags: LOOP | LOCOMOTION,
            receivers: vec![id, trans, hip],
        };
        let animation = AttachedFighterAnimation::from_binding(&scene, 0, &aj, &binding).unwrap();
        let motion = Motion {
            index: 1,
            binding,
            animation,
            last: None,
        };
        let rig = Skeleton {
            root: 0,
            root_scale: [1.; 3],
            scale_receiver: 2,
            translation: 1,
            secondary: None,
        };
        let archive = Archive {
            kind: FighterKind::new(1).unwrap(),
            count: 2,
            common: DatFile::parse(&aj).unwrap(),
            data: DatFile::parse(&aj).unwrap(),
            popo: None,
            aj,
            blend: vec![0; 2],
        };
        let replay = ReplayRig {
            source: HsdSource {
                policy,
                focus: None,
                scene,
                evaluator,
            },
            rig,
            archive,
            motions: vec![motion],
            unavailable: vec![false; 2],
            transforms: vec![],
            hidden: vec![],
            flags: 0,
        };
        // A previous test on this worker may have used the same viewer.
        struct Restore(crate::Viewer);
        impl Drop for Restore {
            fn drop(&mut self) {
                crate::VIEW.with_borrow_mut(|v| std::mem::swap(v, &mut self.0));
            }
        }
        let _restore = Restore(crate::VIEW.with_borrow_mut(|v| {
            std::mem::replace(
                v,
                crate::Viewer {
                    model: Some(replay),
                    ..Default::default()
                },
            )
        }));
        for flags in [LOOP | LOCOMOTION, LOOP] {
            crate::VIEW.with_borrow_mut(|v| {
                v.model.as_mut().unwrap().motions[0].binding.packed_flags = flags
            });
            for frame in [0., 1., 8., 10., 7., 0., 5., 3., 6., 21.] {
                for facing in [-1, 1] {
                    let result = crate::render(1, 2, frame, 5., facing, 0., 0., 0xabcdef);
                    assert_ne!(result, 0);
                    let k = if flags & LOCOMOTION == 0 {
                        (frame % 12.) as i32
                    } else {
                        0
                    };
                    let x = if facing < 0 {
                        -(k + 3) * 5
                    } else {
                        (k + 1) * 5
                    };
                    crate::VIEW.with_borrow(|v| {
                        assert_eq!(v.surface.bounds, [x, -10, 10, 10, 1]);
                        assert_eq!(v.surface.rgba, vec![0xffabcdef; 100]);
                    });
                }
            }
        }
    }
}
