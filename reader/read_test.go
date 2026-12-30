package reader

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"testing"
)

// The hub's own test posts the same file, so the two sides cannot drift.
func TestReportIsWhatVantageTakes(t *testing.T) {
	want, err := os.ReadFile("testdata/report.json")
	if err != nil {
		t.Fatal(err)
	}
	got, err := json.Marshal(Report{Host: "ada-laptop", CPU: CPU{Cores: 12, Used: 3.1}, Memory: Memory{Total: 38654705664, Used: 31138512896}, Disk: Disk{Total: 1000000000000, Free: 390000000000}})
	if err != nil {
		t.Fatal(err)
	}
	var flat bytes.Buffer
	if err := json.Compact(&flat, want); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, flat.Bytes()) {
		t.Fatalf("report\n%s\nwant\n%s", got, flat.Bytes())
	}
}

func TestReadsThisComputer(t *testing.T) {
	r, err := Read(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if r.Host == "" || r.CPU.Used < 0 || r.CPU.Used > float64(r.CPU.Cores) || r.Memory.Used == 0 || r.Memory.Used > r.Memory.Total || r.Disk.Free == 0 || r.Disk.Free > r.Disk.Total {
		t.Fatalf("not a computer's figures: %+v", r)
	}
	t.Logf("%+v", r)
}
