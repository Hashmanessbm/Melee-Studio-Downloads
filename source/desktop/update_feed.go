package main

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

//go:embed version.txt
var releaseVersion string

const (
	publisherID  int64 = 371929197
	updatesRepo        = "Hashmanessbm/Melee-Studio-Downloads"
	updatesAPI         = "https://api.github.com/repos/" + updatesRepo + "/releases/latest"
	releasesBase       = "https://github.com/" + updatesRepo + "/releases/"
	maxMetadata  int64 = 1 << 20
	maxAssetSize int64 = 512 << 20
)

var (
	releaseSyntax  = regexp.MustCompile(`^(0|[1-9][0-9]{0,7})\.(0|[1-9][0-9]{0,7})\.(0|[1-9][0-9]{0,7})$`)
	errBadRelease  = errors.New("The release could not be verified. No update installed. Check the official downloads page.")
	errNoNetwork   = errors.New("GitHub could not be reached. Check your connection and try again.")
	errBadDownload = errors.New("This download is incomplete or does not match the official release. Try again.")
)

func semverParts(v string) ([3]int, error) {
	var p [3]int
	if !releaseSyntax.MatchString(v) {
		return p, errBadRelease
	}
	for i, s := range strings.Split(v, ".") {
		p[i], _ = strconv.Atoi(s)
	}
	return p, nil
}
func newerVersion(v, current string) (newer, major bool, err error) {
	a, e := semverParts(v)
	if e != nil {
		return false, false, e
	}
	b, e := semverParts(current)
	if e != nil {
		return false, false, e
	}
	for i := range a {
		if a[i] != b[i] {
			return a[i] > b[i], i == 0, nil
		}
	}
	return false, false, nil
}

type releasePerson struct {
	ID int64 `json:"id"`
}
type releaseFile struct {
	Name     string        `json:"name"`
	State    string        `json:"state"`
	Size     int64         `json:"size"`
	Digest   string        `json:"digest"`
	URL      string        `json:"browser_download_url"`
	Uploader releasePerson `json:"uploader"`
}
type releaseRecord struct {
	Draft      bool          `json:"draft"`
	Prerelease bool          `json:"prerelease"`
	Tag        string        `json:"tag_name"`
	Page       string        `json:"html_url"`
	Author     releasePerson `json:"author"`
	Notes      string        `json:"body"`
	Assets     []releaseFile `json:"assets"`
}
type updatePlan struct {
	version, notes  string
	complete, patch releaseFile
}

func decodeFeed(raw []byte, current, edition string) (updatePlan, error) {
	var r releaseRecord
	if (edition != "Main" && edition != "Full") || json.Unmarshal(raw, &r) != nil || r.Draft || r.Prerelease || r.Author.ID != publisherID ||
		!strings.HasPrefix(r.Tag, "v") || r.Page != releasesBase+"tag/"+r.Tag {
		return updatePlan{}, errBadRelease
	}
	version := r.Tag[1:]
	newer, major, e := newerVersion(version, current)
	if e != nil || !newer {
		return updatePlan{}, e
	}
	plan := updatePlan{version: version}
	// Bounded plain text only. Neither HTML nor links from notes are executed.
	lines := []rune(strings.TrimSpace(r.Notes))
	if len(lines) > 1800 {
		lines = append(lines[:1800], '…')
	}
	plan.notes = string(lines)
	prefix := "Melee_Studio_" + edition
	for _, a := range r.Assets {
		var file *releaseFile
		switch a.Name {
		case prefix + ".zip":
			file = &plan.complete
		case prefix + "_Patch.zip":
			if !major {
				file = &plan.patch
			}
		}
		if file == nil {
			continue
		}
		sum, err := hex.DecodeString(strings.TrimPrefix(a.Digest, "sha256:"))
		if file.Size != 0 || a.State != "uploaded" || a.Size < 1 || a.Size > maxAssetSize ||
			a.URL != releasesBase+"download/"+r.Tag+"/"+a.Name || a.Uploader.ID != publisherID ||
			!strings.HasPrefix(a.Digest, "sha256:") || err != nil || len(sum) != sha256.Size {
			return updatePlan{}, errBadRelease
		}
		*file = a
	}
	if plan.complete.Size == 0 {
		return updatePlan{}, errBadRelease
	}
	if plan.patch.Size >= plan.complete.Size {
		plan.patch = releaseFile{}
	}
	return plan, nil
}
func updateHTTPClient() *http.Client {
	return &http.Client{Timeout: 30 * time.Minute, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) == 0 || len(via) > 4 || via[0].URL.Host != "github.com" || req.URL.Scheme != "https" || req.URL.User != nil ||
			req.URL.Host != "release-assets.githubusercontent.com" && req.URL.Host != "objects.githubusercontent.com" {
			return errBadRelease
		}
		return nil
	}}
}
func updateGET(ctx context.Context, client *http.Client, url string) (*http.Response, error) {
	req, e := http.NewRequestWithContext(ctx, "GET", url, nil)
	if e != nil {
		return nil, errBadRelease
	}
	req.Header.Set("User-Agent", "Melee-Studio-Updater")
	req.Header.Set("Accept-Encoding", "identity")
	if url == updatesAPI {
		req.Header.Set("Accept", "application/vnd.github+json")
	}
	res, e := client.Do(req)
	if e != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if errors.Is(e, errBadRelease) {
			return nil, errBadRelease
		}
		return nil, errNoNetwork
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		if res.StatusCode == 403 || res.StatusCode == 429 {
			return nil, errors.New("GitHub is limiting requests. Try again later or use the official downloads page.")
		}
		return nil, fmt.Errorf("GitHub returned HTTP %d. Try again later or use the official downloads page.", res.StatusCode)
	}
	return res, nil
}
func fetchRelease(ctx context.Context, client *http.Client) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	res, err := updateGET(ctx, client, updatesAPI)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, maxMetadata+1))
	if err != nil {
		return nil, errNoNetwork
	}
	if int64(len(b)) > maxMetadata {
		return nil, errBadRelease
	}
	return b, nil
}
func downloadUpdate(ctx context.Context, client *http.Client, a releaseFile, dest string, progress func(int64, int64)) error {
	res, e := updateGET(ctx, client, a.URL)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	if res.ContentLength >= 0 && res.ContentLength != a.Size {
		return errBadDownload
	}
	f, e := os.OpenFile(dest, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return errors.New("Cannot create the temporary update. Check free space and permissions.")
	}
	defer f.Close()
	h := sha256.New()
	var n int64
	buf := make([]byte, 128*1024)
	reader := io.LimitReader(res.Body, a.Size+1)
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		count, err := reader.Read(buf)
		if count > 0 {
			n += int64(count)
			if n > a.Size {
				return errBadDownload
			}
			if _, e = f.Write(buf[:count]); e != nil {
				return errors.New("Could not save the download. Check free space.")
			}
			h.Write(buf[:count])
			progress(n, a.Size)
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return errBadDownload
		}
	}
	if f.Close() != nil || n != a.Size || "sha256:"+hex.EncodeToString(h.Sum(nil)) != a.Digest {
		return errBadDownload
	}
	return nil
}
