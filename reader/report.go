package reader

// Report is version 1 of what the reader says.
type Report struct {
	// Host is the computer's own name.
	Host   string `json:"host"`
	CPU    CPU    `json:"cpu"`
	Memory Memory `json:"memory"`
	Disk   Disk   `json:"disk"`
}

// CPU is counted in cores.
type CPU struct {
	Cores int     `json:"cores"`
	Used  float64 `json:"used"`
}

// Memory is counted in bytes. Used is what a program could not take now.
type Memory struct {
	Total uint64 `json:"total"`
	Used  uint64 `json:"used"`
}

// Disk is the disk that holds the person's home folder, in bytes.
type Disk struct {
	Total uint64 `json:"total"`
	Free  uint64 `json:"free"`
}
