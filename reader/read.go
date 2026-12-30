package reader

import (
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"runtime"
	"time"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/disk"
	"github.com/shirou/gopsutil/v4/mem"
)

// look is how long the CPU is watched: long enough that one short burst
// does not read as a busy computer.
const look = 2 * time.Second

// Read says how the computer does now. It takes about two seconds.
func Read(ctx context.Context) (Report, error) {
	host, err := os.Hostname()
	if err != nil {
		return Report{}, fmt.Errorf("reader: the computer's name: %w", err)
	}
	busy, err := cpu.PercentWithContext(ctx, look, false)
	if err != nil {
		return Report{}, fmt.Errorf("reader: cpu: %w", err)
	}
	if len(busy) != 1 {
		return Report{}, errors.New("reader: cpu: no figure for the whole computer")
	}
	memory, err := mem.VirtualMemoryWithContext(ctx)
	if err != nil {
		return Report{}, fmt.Errorf("reader: memory: %w", err)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return Report{}, fmt.Errorf("reader: the home folder: %w", err)
	}
	room, err := disk.UsageWithContext(ctx, home)
	if err != nil {
		return Report{}, fmt.Errorf("reader: disk: %w", err)
	}
	cores := runtime.NumCPU()
	return Report{
		Host:   host,
		CPU:    CPU{Cores: cores, Used: math.Round(busy[0]*float64(cores)) / 100},
		Memory: Memory{Total: memory.Total, Used: memory.Total - min(memory.Available, memory.Total)},
		Disk:   Disk{Total: room.Total, Free: room.Free},
	}, nil
}
