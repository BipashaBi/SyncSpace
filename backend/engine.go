package main

import (
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"sync"
	"time"
)

type job struct {
	ImageIDs []string `json:"imageIDs,omitempty"`
	Kind     string   `json:"kind,omitempty"`
	Seed     *seed    `json:"seed,omitempty"`
	State    []byte   `json:"state,omitempty"`
	Updates  [][]byte `json:"updates,omitempty"`
}
type result struct {
	Images   []string `json:"images"`
	State    []byte   `json:"state"`
	Accepted []bool   `json:"accepted"`
	Delta    []byte   `json:"delta"`
	Title    string   `json:"title"`
}

// Use the same Yjs implementation as the browser. The child has no listener,
// credentials or authoritative state. A crash leaves the committed snapshot intact.
type engine struct {
	mu     sync.Mutex
	cmd    *exec.Cmd
	input  *json.Encoder
	output *json.Decoder
}

func (e *engine) start() error {
	cmd := exec.Command("node", "--max-old-space-size=192", "worker.mjs")
	cmd.Env = []string{"PATH=" + os.Getenv("PATH")}
	cmd.Stderr = os.Stderr
	input, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	e.cmd = cmd
	e.input = json.NewEncoder(input)
	e.output = json.NewDecoder(output)
	return nil
}
func (e *engine) stop() {
	if e.cmd != nil {
		e.cmd.Process.Kill()
		e.cmd.Wait()
		e.cmd = nil
	}
}
func (e *engine) close() { e.mu.Lock(); defer e.mu.Unlock(); e.stop() }
func (e *engine) compute(j job) (result, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.cmd == nil {
		if err := e.start(); err != nil {
			return result{}, err
		}
	}
	proc := e.cmd.Process
	timer := time.AfterFunc(5*time.Second, func() { proc.Kill() })
	defer timer.Stop()
	var v result
	err := e.input.Encode(j)
	if err == nil {
		err = e.output.Decode(&v)
	}
	if err != nil {
		e.stop()
		return result{}, err
	}
	if len(v.State) == 0 || len(v.Accepted) != len(j.Updates) {
		return result{}, errors.New("invalid CRDT response")
	}
	return v, nil
}
