//go:build !windows

package main

import (
	"errors"
	"fmt"
)

func shellFolder(id int, fallback string) string { return fallback }
func notifyProblem(msg string)                   { fmt.Println(msg) }
func startWindow(url string) error               { fmt.Println(url); return nil }
func pickPath(kind, prior string) (string, error) {
	return "", errors.New("Native folder selection requires Windows.")
}
func openDirectory(p string) error { return nil }
