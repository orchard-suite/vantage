// Package reader is Vantage's reader: it says how busy a computer is, its
// CPU, its memory, and its disk, so the people who run Sprout see how each
// computer that chats run on is doing. Tender carries it and posts what it
// reads to Vantage.
//
// It only reads numbers the operating system keeps for the whole computer,
// and the computer's own name. Never a program, a file, a folder, or a
// person.
package reader

// Name is the reader's name, in Tender's settings and in the address
// Vantage serves it under.
const Name = "vantage"

// Version is the report version Read writes.
const Version = 1
