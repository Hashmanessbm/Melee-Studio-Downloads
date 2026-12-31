// SPDX-License-Identifier: GPL-3.0-or-later
//! One user-supplied rig per WebAssembly instance. Project the deformed,
//! visible triangles onto the stage plane. The only rendering output is
//! an opaque, single-ink bitmap, with zero alpha outside the mesh.
mod replay;
use replay::{MAX_BLEND, ReplayRig, Transition};
use std::cell::RefCell;

const LIMIT: usize = 16 * 1024 * 1024;
const DIM: i32 = 1536;
type Point = [f32; 2];

#[derive(Default)]
struct Surface {
    points: Vec<Point>,
    indices: Vec<[usize; 3]>,
    rgba: Vec<u32>,
    bounds: [i32; 5],
}
impl Surface {
    fn raster(&mut self, color: u32, anim: i32) -> usize {
        if self.indices.is_empty() {
            return 0;
        }
        let mut lo = [f32::INFINITY; 2];
        let mut hi = [f32::NEG_INFINITY; 2];
        for &[x, y] in &self.points {
            if !x.is_finite() || !y.is_finite() {
                return 0;
            }
            lo[0] = lo[0].min(x);
            lo[1] = lo[1].min(y);
            hi[0] = hi[0].max(x);
            hi[1] = hi[1].max(y);
        }
        // Keep compact silhouettes intact at high zoom even if the pivot
        // sits outside the bitmap. Bound memory by extent, not pivot distance.
        let axis = |i: usize| {
            let low = lo[i].floor().clamp(-8192., 8192.) as i32;
            let high = hi[i].ceil().clamp(-8192., 8192.) as i32;
            let size = (high - low).min(DIM);
            (low + (high - low - size) / 2, size)
        };
        let (x0, w) = axis(0);
        let (y0, h) = axis(1);
        if w <= 0 || h <= 0 {
            return 0;
        }
        self.rgba.clear();
        self.rgba.resize((w * h) as usize, 0);
        self.bounds = [x0, y0, w, h, anim];
        let ink = color | 0xff000000;
        // Pixel-centre half-open spans make the result independent of
        // winding, vertex order and triangle overlap. Solid interiors
        // mean depth ordering of a single fighter is immaterial.
        for &[a, b, c] in &self.indices {
            let [mut a, mut b, mut c] = [self.points[a], self.points[b], self.points[c]];
            if b[1] < a[1] {
                std::mem::swap(&mut a, &mut b)
            }
            if c[1] < b[1] {
                std::mem::swap(&mut b, &mut c)
            }
            if b[1] < a[1] {
                std::mem::swap(&mut a, &mut b)
            }
            let low = ((a[1] - 0.5).ceil() as i32).max(y0);
            let high = ((c[1] - 0.5).ceil() as i32).min(y0 + h);
            for y in low..high {
                let scan = y as f32 + 0.5;
                let hit = |p: Point, q: Point| p[0] + (scan - p[1]) * (q[0] - p[0]) / (q[1] - p[1]);
                let l = hit(a, c);
                let r = if scan < b[1] { hit(a, b) } else { hit(b, c) };
                let from = ((l.min(r) - 0.5).ceil() as i32).clamp(x0, x0 + w);
                let to = ((l.max(r) - 0.5).ceil() as i32).clamp(x0, x0 + w);
                let row = (y - y0) * w - x0;
                if from < to {
                    self.rgba[(row + from) as usize..(row + to) as usize].fill(ink);
                }
            }
        }
        self.rgba.as_ptr() as usize
    }
}

#[derive(Default)]
struct Viewer {
    buffer: Vec<u8>,
    refs: Vec<Vec<u8>>,
    model: Option<ReplayRig>,
    incoming: Option<Transition>,
    surface: Surface,
}
thread_local! {static VIEW:RefCell<Viewer>=RefCell::new(Viewer::default());}
#[unsafe(no_mangle)]
pub extern "C" fn reserve(n: usize) -> usize {
    if n == 0 || n > LIMIT {
        return 0;
    }
    VIEW.with_borrow_mut(|v| {
        v.buffer.resize(n, 0);
        v.buffer.as_mut_ptr() as usize
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn add_reference() -> i32 {
    VIEW.with_borrow_mut(|v| {
        if v.refs.len() >= 5 || v.buffer.is_empty() {
            return 0;
        }
        v.refs.push(std::mem::take(&mut v.buffer));
        1
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn attach(kind: u32) -> i32 {
    VIEW.with_borrow_mut(|v| {
        let bytes = std::mem::take(&mut v.buffer);
        let files = std::mem::take(&mut v.refs);
        v.incoming = None;
        v.model = None;
        match ReplayRig::open(&bytes, files, kind) {
            Ok(m) => {
                v.model = Some(m);
                1
            }
            Err(code) => code,
        }
    })
}

// One-shot metadata belongs to exactly one draw even when two players
// share the same fighter. The source pose always comes from the replay.
#[unsafe(no_mangle)]
pub extern "C" fn transition(from: u32, frame: f32, age: f32) {
    VIEW.with_borrow_mut(|v| {
        v.incoming = (frame.is_finite() && frame >= 0. && (0.0..MAX_BLEND).contains(&age))
            .then_some(Transition {
                from: from as usize,
                frame,
                age,
            });
    });
}
#[unsafe(no_mangle)]
pub extern "C" fn motion_flags() -> u32 {
    VIEW.with_borrow(|v| v.model.as_ref().map_or(0, |m| m.flags))
}
#[unsafe(no_mangle)]
pub extern "C" fn bounds() -> usize {
    VIEW.with_borrow(|v| v.surface.bounds.as_ptr() as usize)
}

#[unsafe(no_mangle)]
pub extern "C" fn render(
    anim: u32,
    alternative: u32,
    frame: f32,
    zoom: f32,
    direction: i32,
    dx: f32,
    dy: f32,
    color: u32,
) -> usize {
    VIEW.with_borrow_mut(|v| {
        let transition = v.incoming.take();
        if !(0.0..=40.0).contains(&zoom) || !frame.is_finite() || !dx.is_finite() || !dy.is_finite()
        {
            return 0;
        }
        let Some(fighter) = v.model.as_mut() else {
            return 0;
        };
        let Some((index, scene, work)) = fighter.evaluate(
            anim as usize,
            alternative as usize,
            frame,
            direction,
            transition,
        ) else {
            return 0;
        };
        let s = &mut v.surface;
        s.points.clear();
        s.indices.clear();
        for (root, draw) in scene.roots.iter().zip(&work.roots) {
            for packet in &draw.packets {
                if !packet.visible || packet.vertex_count == 0 {
                    continue;
                }
                let polygon = &root.joints[packet.joint_index.0].display_objects
                    [packet.display_object_index]
                    .polygons[packet.polygon_index];
                let start = s.points.len();
                let Some(verts) = draw
                    .positions
                    .get(packet.first_vertex..packet.first_vertex + packet.vertex_count)
                else {
                    return 0;
                };
                s.points
                    .extend(verts.iter().map(|[x, y, _]| [dx + x * zoom, dy - y * zoom]));
                for &[a, b, c] in &polygon.decoded.triangles {
                    if a.max(b).max(c) >= verts.len() {
                        return 0;
                    }
                    s.indices.push([start + a, start + b, start + c]);
                }
            }
        }
        s.raster(color, index as i32)
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn opaque_and_seamless() {
        let mut s = Surface::default();
        s.points = vec![[-4., -8.], [3., -8.], [3., 0.], [-4., 0.]];
        s.indices = vec![[0, 1, 2], [3, 2, 0]];
        s.raster(0x123456, 5);
        assert_eq!(s.bounds, [-4, -8, 7, 8, 5]);
        assert_eq!(s.rgba, vec![0xff123456; 56]);
        s.indices.truncate(1);
        s.raster(0x654321, 6);
        assert!(s.rgba.contains(&0));
        assert!(s.rgba.contains(&0xff654321));
        assert!(s.rgba.iter().all(|p| *p == 0 || *p == 0xff654321));
        let first = s.rgba.clone();
        s.indices[0].reverse();
        s.raster(0x654321, 6);
        assert_eq!(s.rgba, first);
    }
    #[test]
    fn invalid_source_is_rejected() {
        assert_eq!(reserve(LIMIT + 1), 0);
        reserve(32);
        assert_eq!(attach(2), -1);
        assert_eq!(render(0, 0, 0., 4., 1, 0., 0., 0), 0);
    }
}

#[cfg(test)]
mod playback_tests {
    use super::*;
    #[test]
    fn high_zoom_uses_actual_pivot_relative_edges() {
        let mut s = Surface::default();
        s.points = vec![[900., -1080.], [925., -1080.], [925., -980.], [900., -980.]];
        s.indices = vec![[0, 1, 2], [0, 2, 3]];
        assert_ne!(s.raster(0xffffff, 1), 0);
        assert_eq!(s.bounds, [900, -1080, 25, 100, 1]);
        assert_eq!(s.rgba, vec![0xffffffff; 2500]);
    }
    #[test]
    fn transition_is_consumed_even_when_a_draw_fails() {
        transition(2, 0., 1.);
        assert!(VIEW.with_borrow(|v| v.incoming.is_some()));
        assert_eq!(render(1, 2, -1., f32::NAN, 1, 0., 0., 0), 0);
        assert!(VIEW.with_borrow(|v| v.incoming.is_none()));
        transition(0, 0., f32::INFINITY);
        assert!(VIEW.with_borrow(|v| v.incoming.is_none()));
    }
}
