package main

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// This handler sits behind the desktop service's loopback, origin, POST and
// per-session checks. A request may select a known in-disc name only. Even a
// corrupt image cannot send arbitrary ranges to the client: verify the exact
// length and digest of the entire requested object before writing any bytes.
func serveSolid(w http.ResponseWriter, r *http.Request, image string) {
	q := r.URL.Query()
	name := q.Get("name")
	spec, ok := solidCatalog[name]
	if !ok || len(q) != 1 || len(q["name"]) != 1 {
		http.Error(w, "Unsupported fighter resource.", http.StatusNotFound)
		return
	}
	ext := strings.ToLower(filepath.Ext(image))
	if !filepath.IsAbs(image) || strings.HasPrefix(filepath.ToSlash(image), "//") || (ext != ".iso" && ext != ".gcm") {
		http.Error(w, "In Capture setup, choose your local, uncompressed NTSC 1.02 Melee ISO or GCM for this view.", http.StatusBadRequest)
		return
	}
	const unavailable = "The configured disc image is unavailable. Choose it again in Capture setup."
	stat, err := os.Stat(image)
	if err != nil || !stat.Mode().IsRegular() {
		http.Error(w, unavailable, http.StatusBadRequest)
		return
	}
	f, err := os.Open(image)
	if err != nil {
		http.Error(w, unavailable, http.StatusBadRequest)
		return
	}
	defer f.Close()
	data, err := readSolid(f, stat.Size(), name, spec)
	if err != nil {
		fail(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	_, _ = w.Write(data)
}

type solidAsset struct {
	size   int
	digest string
}

// GameCube boot header and filesystem table, big-endian byte offsets.
// https://www.gc-forever.com/yagcd/chap13.html
// The listed filename is never joined to a path on the host computer.
func readSolid(disc io.ReaderAt, length int64, name string, want solidAsset) ([]byte, error) {
	const headerSize = 0x440
	const maxBlock = 4 << 20
	const entrySize = 12
	badDisc := errors.New("Choose a plain US Melee 1.02 disc image (GALE01, revision 2).")
	badTable := errors.New("Could not read the game image’s file table. Check the source ISO.")
	badAsset := errors.New("This fighter needs its original, unmodified NTSC 1.02 game data.")
	var header [headerSize]byte
	be := binary.BigEndian.Uint32
	if _, err := disc.ReadAt(header[:], 0); err != nil || string(header[:8]) != "GALE01\x00\x02" || be(header[0x1c:]) != 0xc2339f3d {
		return nil, badDisc
	}
	base := int64(be(header[0x424:]))
	n := int64(be(header[0x428:]))
	if base < headerSize || n < entrySize || n > maxBlock || base+n > length {
		return nil, badTable
	}
	table := make([]byte, n)
	if _, err := disc.ReadAt(table, base); err != nil || table[0] != 1 {
		return nil, badTable
	}
	count := int64(be(table[8:]))
	if count < 2 || count*entrySize >= n {
		return nil, badTable
	}
	names := table[count*entrySize:]
	for pos := int64(entrySize); pos < count*entrySize; pos += entrySize {
		entry := table[pos : pos+entrySize]
		if entry[0] != 0 {
			continue
		}
		i := int64(be(entry[:4]) & 0xffffff)
		end := i + int64(len(name))
		if end >= int64(len(names)) || names[end] != 0 || string(names[i:end]) != name {
			continue
		}
		offset := int64(be(entry[4:]))
		size := int64(be(entry[8:]))
		if size < 1 || size > maxBlock || size != int64(want.size) || offset < headerSize || offset+size > length {
			return nil, badAsset
		}
		data := make([]byte, size)
		if _, err := disc.ReadAt(data, offset); err != nil {
			return nil, badAsset
		}
		digest := sha256.Sum256(data)
		if hex.EncodeToString(digest[:]) != want.digest {
			return nil, badAsset
		}
		return data, nil
	}
	return nil, badAsset
}

// Public file metadata from melee-dat 0.3.0, Saavylab LLC, GPL-3.0-or-later.
// https://crates.io/crates/melee-dat/0.3.0
// reference-catalog.json and vanilla-files.json. Partial list, limited to
// shared tables, roster entries, animation archives and neutral costumes.
// This table contains no models, textures, animations or game files.
var solidCatalog = map[string]solidAsset{
	"PlCa.dat":   {161726, "4cf61a52737d464df9298fd15573345fb3b9a15c79ab47dce4fd2e3e707917af"},
	"PlCaAJ.dat": {1633440, "a9a0ccc2382a2f02d5423675469719488540dd119a14577712c97348f70e1c1a"},
	"PlCaNr.dat": {525805, "bdc91f7bde1da16ceefe332876c20b65b36ba2f30a1e94b59bb24a2f9fcfe163"},
	"PlCl.dat":   {289480, "8714518ba47b4fb3eb622ad2bf51e054ffc53d567dcb810971eb3546c5c29f32"},
	"PlClAJ.dat": {1862592, "bebb0bec8cce4c559b9da1179008e10bbf17361a198988c9a1f4a3327724592b"},
	"PlClNr.dat": {452046, "98bfb9e26a6fc6b7ebf7b1d1afdc0697b9368aa39fbee7f7c3a84e938922d964"},
	"PlCo.dat":   {149101, "63841336337eb5a7366b06ccc60ea4bd37c3604ab56e19939d78b9aa9cdd234c"},
	"PlDk.dat":   {172229, "c6cd090eda7e96da6fbd6d5dd4296a91eab7cab99c5b007244b090f5de799d6f"},
	"PlDkAJ.dat": {1599360, "320ad74918bd4f93c872b2cd396e730b2234ecaea96dbea3fdcf3287d8a636d6"},
	"PlDkNr.dat": {641740, "7e8a90c28adb183dca3a652eb3796b65ddecff07c8664705e31057a599b76cb6"},
	"PlDr.dat":   {251170, "dbd729b1e038a6da6a90a732416aca164f5e55dc2ec7024555a6eaa0a926bb8c"},
	"PlDrAJ.dat": {1280960, "f718e88d7d1188d4e55ce66111788d7db6c6fcaeaf2db7c728e2cca5aa0931b3"},
	"PlDrNr.dat": {483014, "c1be714a4f9c4a5ef24770f427fc13d9b9d315e6ef7eb71a13b9d78d67d7f672"},
	"PlFc.dat":   {237784, "c3c21545bff00fc1d0926f0fb3913cefedbbb7f4af1b928d2e73eed6cff5188c"},
	"PlFcAJ.dat": {1495328, "42a018073edad4d88255c3c2c38709ba71337712a70f594656040bc62ba30960"},
	"PlFcNr.dat": {243994, "c03edcf21d5a0eeee0e36fd28c68db7fd5f7b33e249f149c931b26ceefb03317"},
	"PlFe.dat":   {268085, "5d8ec1eb2821e8700ee3ed8020d1b57ca5f857468dad3eddfc28bbc398169648"},
	"PlFeAJ.dat": {2027200, "8c235de3cd367e91c4db74e902f7b064dc8f1a2e34bb8515006c19f8e13fbd99"},
	"PlFeNr.dat": {660284, "0e861f97db059e2672b7102601ff66e55430a1fe24a530d1a6f4630f5af642a7"},
	"PlFx.dat":   {259850, "846b075d3379de041ecfb5504f5442484c23783422a0851851c96489d697b690"},
	"PlFxAJ.dat": {1525984, "a9f3865a0c085b321876543900625d7d54dfef5fe2438ea8068f6221073a6c7d"},
	"PlFxNr.dat": {362978, "f1ebe2af74d34be113614da3204730ea6d09b078ebf8a82d2a9036d58d8e4f8b"},
	"PlGn.dat":   {201400, "5e38291dae0e0cb70e1d337ea824081f5f9a19a592a2427c7525b3ef3f8f2388"},
	"PlGnAJ.dat": {1649216, "a114e63dba362a50a07fd6663233c6d1b4db6c8b3a2660a7a4825eb90828335a"},
	"PlGnNr.dat": {387979, "0d95bb9a89a9f5703f0edbc298d8083ac9c960843eea993eed9c0781403c6f8f"},
	"PlGw.dat":   {260320, "1c057a2882b7b42f3184b96ddf5221cae50e69652b00f6c78819c819804e0a1f"},
	"PlGwAJ.dat": {1139968, "d6551ac7c65c061451a18f55a3e5b1cbc8e6e89c20d0faaa0f4578386148e986"},
	"PlGwNr.dat": {113895, "7b264bd18e48285890719ab335a731a62fa0857720368c891e8cc31a2ad65a34"},
	"PlKb.dat":   {198866, "bae86007bbdcdd6bea67ddc0309280c47f7e94557de0f7d5469b5c19d0755cd7"},
	"PlKbAJ.dat": {1721600, "f4999598dd9e4ca5f3c028894e894358a4a7bf18aaddec80ebda7a35756e1214"},
	"PlKbNr.dat": {283994, "e3db48105d6d76316f64481567472fa17212c3d35f8d6130c18b06473e9445d5"},
	"PlKp.dat":   {195840, "a21afa0e015957170f48305fd9414c041955ccf6991ea1b18a6f9142e063d24d"},
	"PlKpAJ.dat": {1640768, "bd1c49c324b987f8935efd23b2319c1c25627594878c94fc90de3346d60c0b71"},
	"PlKpNr.dat": {518222, "bc180ce36b615e684d2a5a8cb5b55da4e9c66df901b5d0fb160a7e0f385e890f"},
	"PlLg.dat":   {172308, "bbd86022d8a43109c69194a2361fb83d9705fa7c9e1723615e06c1e20bf7f1aa"},
	"PlLgAJ.dat": {1334304, "7b95e82a45c58eb689d3c793980516147a2bff54a7b9503ea34be0e7a7d5edd4"},
	"PlLgNr.dat": {373094, "da57296c284d41dbd6410958ed228818be7a48a8f355aed7e7e5037d18b3dd09"},
	"PlLk.dat":   {239099, "9f7c804278054b2cc7dfe0c4b87d69bcf1511df9fd673190c2ce84cc68e76bc8"},
	"PlLkAJ.dat": {1691040, "b2a89662a36b72b3dcf0421208f1122151fb05422c3d7de3c1f048703ab71088"},
	"PlLkNr.dat": {491572, "f16c7c62a42c20965111c851a7096e91008c4420d5273aed144e090d061911c1"},
	"PlMr.dat":   {194992, "929cdf08c31bc75156ccef05238f2b16dc4d0b187ed1bb4f0a628a2466fb7f7a"},
	"PlMrAJ.dat": {1259328, "4bd9593e6f0d980b4441891b62ea84a08c099471d695a614974c67223ab5872f"},
	"PlMrNr.dat": {473522, "518df5b1d1ce6775a636f4ca8e8e62fb24be65013cd586451c21a181824903ae"},
	"PlMs.dat":   {175023, "0c4b7e49c8d18bfb3f5fd8c463d7c00b70292fa971b1ee94caf99548ba5b45b2"},
	"PlMsAJ.dat": {1942752, "a9560b7fdfca328dd3deeb6e999edc7ea1e89abe837c3846afdd46972b2ca308"},
	"PlMsNr.dat": {594960, "e4f2b635373f23510d81cdb395b9633501ca52135f7694eb9a31af7aebe38c72"},
	"PlMt.dat":   {197653, "c59ce7ec4f303f9b647a8f1205a1be8a4d6466a984649df2dd7f038e1db631ed"},
	"PlMtAJ.dat": {1352896, "839288f618597c2b0024a1c598c7de90fe0126b3767a7814b9e12e709e1673dd"},
	"PlMtNr.dat": {263344, "70b92d06abc9ea94773151b8771b79b4184ebc8505bbc42b4450e29b347af7d3"},
	"PlNn.dat":   {94630, "83bc4d19539a9f9bc3f4e85d38e190899e9330eb424565dcb1605401582b0cc2"},
	"PlNnAJ.dat": {47232, "74b6a81a0aeea0bd986f389202cd45a0d640d461315c2f12de2821a53354ff82"},
	"PlNnNr.dat": {350748, "b49241ac2c1f8743ebfc5ae0c35250459e328d121d1a670d5d5a37794347fdd2"},
	"PlNs.dat":   {356055, "a190a1df18783d3ec2adbc44e6b63b395e75152e264f2f1d80843375a64a1070"},
	"PlNsAJ.dat": {1691968, "ab9fc4150ee75572da14b412102e443658f01eac7e212ee5b26e231a31185737"},
	"PlNsNr.dat": {373256, "cbab9be273be3d833445fbda5dca7c4e4f91f01449083ecc818e4b344a055c53"},
	"PlPc.dat":   {240228, "b4683893f3face7492dfbb1141c0f17e8cb8a4cb9599657a4a997c462119f169"},
	"PlPcAJ.dat": {1045312, "62d4611039faba41fce2c938b9332d7a67b8c31ec24b91fa7901835ec198591d"},
	"PlPcNr.dat": {168974, "1ef41aca56265468d34fafe146577637c2d01b4be0cc3aafe17253739509a3b9"},
	"PlPe.dat":   {269820, "f1e42fd826e7af28683cbf587f32d9c3c249b492487d124f888f8a0073b07de8"},
	"PlPeAJ.dat": {2102080, "fc1f888d05ebc52a48c06681e0b1a52dde3a9113a3910952444f1b72539218ef"},
	"PlPeNr.dat": {809794, "60e309f0a91dd9243b2a283caeabb6fcb0c734b681f6a85ff185e0b81c960c0d"},
	"PlPk.dat":   {216410, "4befcf5d68af080ad6a18364d126b62f852e3c7f0f3ee3070168aa156bda184b"},
	"PlPkAJ.dat": {1303584, "1b0a8690a71e1927236c52ec3cfc2c32cf247f4aba3d3d882c9abbbe97ccd30c"},
	"PlPkNr.dat": {135634, "97d8799247c710371a4ada9799a3333ec454bd5cfd5191ed7ff16542dba55001"},
	"PlPp.dat":   {109674, "5dd044b2ac5003f18dfca6e3a5197724f383419b4fc31bd4cb0a6205052507c0"},
	"PlPpAJ.dat": {1164448, "353cf263457c03f4dc43e4d3dd560607d9e2e56a218ed33ff4141326ddd87635"},
	"PlPpNr.dat": {350620, "59b82867ced89124e83025fbbd423cec0ad9ce65ebe177e6351ebfeba7c73cdc"},
	"PlPr.dat":   {114528, "17ff81bf214584db3619fffffb97727925ad5f03ce37c80141dd1bff783fb42e"},
	"PlPrAJ.dat": {1087072, "d1ff1d09ef1100ba91159b63e9a72b8a8a2c00ccdd784a58e1586c3b6007f666"},
	"PlPrNr.dat": {244518, "7ff214d08007029a6841a76f8bd730989c352cb52ed704c13f5df13a9bc474c5"},
	"PlSk.dat":   {166907, "b75ee373521c4deb97ea8863e4d07e37b589dc7756c9e375e750e2043075ce89"},
	"PlSkAJ.dat": {1366336, "448f2a9d660da98c64812ca3ac0d1e20e7ce70a5f630f44b753a8aedef91477c"},
	"PlSkNr.dat": {380176, "46dc4659d7112beeb7d0190f9ad8ae28d47a9db8877f6ec503e3c48044b8d29f"},
	"PlSs.dat":   {319219, "8fc0047354d551c8854e9834a3aad08e377f9855ab2572f47d0b41adbf347c22"},
	"PlSsAJ.dat": {1443136, "1c64ba70c454d67282b2b0817cbfd24036cf4bb9dfc24765229e87b402d6be70"},
	"PlSsNr.dat": {401739, "3d14d8e66612ed11c5522608b5f3d50ffd571263c47f4767ae03fdedcc00f291"},
	"PlYs.dat":   {287136, "95649bbf535503832190c9f34f400f27ad9c17523cebed88c1925bad1884f52b"},
	"PlYsAJ.dat": {1493088, "3282abc5431952243958af60e1d06e5aac6e3c185e02e2433d0c247581c1b3fd"},
	"PlYsNr.dat": {294834, "34145fa82daf1180bfb3930c712ecc3b0adccb2342953e522e201c136b9c834f"},
	"PlZd.dat":   {187304, "e523bb0fe551f64aa6ae5b3ae59cd1e62434baeded076d4a5e1ea993e122a79a"},
	"PlZdAJ.dat": {2182400, "c01e3e509fc4daca840c2e38d8dc2158700c8e2dc8a3bb1523b24a260c14d3fa"},
	"PlZdNr.dat": {350082, "aad695c91d980a19f8a355ee4d027601962a7b3882fb0ab768dd0e8d7cd65512"},
}
