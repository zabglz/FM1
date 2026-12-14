// SPDX-License-Identifier: GPL-3.0-only
// MIDI in: every MIDI source the iPad sees (a USB keyboard through the adapter, Bluetooth MIDI, other apps) goes
// into the emulated FM-1's MIDI IN jack, where the firmware reads it with its own driver. Channel messages only.

import CoreMIDI
import Foundation

final class MIDIBridge {
    /// Called on the main queue with each channel message (status, data 1, data 2).
    var onMessage: ((UInt8, UInt8, UInt8) -> Void)?

    private var client = MIDIClientRef()
    private var port = MIDIPortRef()
    private var connected = Set<MIDIUniqueID>()
    private var started = false

    func start() {
        guard !started else { return }
        started = true
        let status = MIDIClientCreateWithBlock("FM1 Skiff" as CFString, &client) { [weak self] note in
            if note.pointee.messageID == .msgSetupChanged {
                DispatchQueue.main.async { self?.connectSources() }
            }
        }
        guard status == noErr else { NSLog("FM1 Skiff: no MIDI client (\(status))"); return }
        let portStatus = MIDIInputPortCreateWithProtocol(client, "FM1 Skiff In" as CFString, ._1_0, &port) { [weak self] list, _ in
            self?.receive(list)
        }
        guard portStatus == noErr else { NSLog("FM1 Skiff: no MIDI port (\(portStatus))"); return }
        connectSources()
    }

    private func connectSources() {
        var present = Set<MIDIUniqueID>()
        for i in 0..<MIDIGetNumberOfSources() {
            let source = MIDIGetSource(i)
            var id: MIDIUniqueID = 0
            MIDIObjectGetIntegerProperty(source, kMIDIPropertyUniqueID, &id)
            present.insert(id)
            if !connected.contains(id), MIDIPortConnectSource(port, source, nil) == noErr {
                connected.insert(id)
            }
        }
        connected.formIntersection(present)                     // unplugged ones connect again when they're back
    }

    // Universal MIDI Packets, MIDI 1.0 protocol: a type 2 word is one channel voice message
    private static let wordsForType: [Int] = [1, 1, 1, 2, 2, 4, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4]
    private static let wordCountOffset = MemoryLayout<MIDIEventPacket>.offset(of: \MIDIEventPacket.wordCount)!
    private static let wordsOffset = MemoryLayout<MIDIEventPacket>.offset(of: \MIDIEventPacket.words)!
    private static let numPacketsOffset = MemoryLayout<MIDIEventList>.offset(of: \MIDIEventList.numPackets)!
    private static let firstPacketOffset = MemoryLayout<MIDIEventList>.offset(of: \MIDIEventList.packet)!

    private func receive(_ list: UnsafePointer<MIDIEventList>) {
        // read the variable-length packets in place: copying one out would read past a short list's end
        let listBase = UnsafeRawPointer(list)
        let packets = listBase.load(fromByteOffset: Self.numPacketsOffset, as: UInt32.self)
        var packet = listBase.advanced(by: Self.firstPacketOffset).assumingMemoryBound(to: MIDIEventPacket.self)
        var messages: [(UInt8, UInt8, UInt8)] = []
        for n in 0..<packets {
            let base = UnsafeRawPointer(packet)
            let count = Int(base.load(fromByteOffset: Self.wordCountOffset, as: UInt32.self))
            var i = 0
            while i < count {
                let word = base.load(fromByteOffset: Self.wordsOffset + i * 4, as: UInt32.self)
                let type = Int(word >> 28)
                if type == 2 {
                    let status = UInt8((word >> 16) & 0xFF)
                    if status >= 0x80 && status < 0xF0 {
                        messages.append((status, UInt8((word >> 8) & 0x7F), UInt8(word & 0x7F)))
                    }
                }
                i += Self.wordsForType[type]
            }
            if n + 1 < packets { packet = UnsafePointer(MIDIEventPacketNext(packet)) }
        }
        guard !messages.isEmpty else { return }
        DispatchQueue.main.async { [weak self] in
            for (s, d1, d2) in messages { self?.onMessage?(s, d1, d2) }
        }
    }
}
