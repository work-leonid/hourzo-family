// Run with swift scripts/hourzo-capture.swift. Ctrl-C releases the shortcut.
// Register only one chord. No global keyboard monitor or clipboard access.
import AppKit
import Carbon

let testing = CommandLine.arguments.contains("--test")
// An opt-in local run checks the system shortcut without touching a real calendar.
let preview = CommandLine.arguments.contains("--preview")
let target = URL(string: preview ? "http://127.0.0.1:4319/?open=task" :
    "https://app.hourzo.com/?open=task")!
let identifier = EventHotKeyID(signature: 0x48525A4F, id: 1)
var received = false
var event = EventTypeSpec(eventClass: OSType(kEventClassKeyboard),
                          eventKind: UInt32(kEventHotKeyPressed))
var hotKey: EventHotKeyRef?
func requireOK(_ status: OSStatus, _ message: String) {
    guard status == noErr else {
        FileHandle.standardError.write(Data("\(message) (\(status))\n".utf8))
        exit(1)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let handler: EventHandlerUPP = { _, event, _ in
    var key = EventHotKeyID()
    guard GetEventParameter(event, EventParamName(kEventParamDirectObject),
                            EventParamType(typeEventHotKeyID), nil,
                            MemoryLayout<EventHotKeyID>.size, nil, &key) == noErr,
          key.signature == identifier.signature && key.id == identifier.id
    else { return OSStatus(eventNotHandledErr) }
    if testing { received = true }
    else {
        let opened = NSWorkspace.shared.open(target)
        if !opened { NSSound.beep() }
        if preview {
            print(opened ? "Local preview opened via global shortcut" : "Cannot open preview")
            exit(opened ? 0 : 1)
        }
    }
    return noErr
}
requireOK(InstallEventHandler(GetApplicationEventTarget(), handler, 1, &event, nil, nil),
          "Не удалось подключить обработчик")
requireOK(RegisterEventHotKey(UInt32(kVK_Return), UInt32(cmdKey | optionKey),
                              identifier, GetApplicationEventTarget(), 0, &hotKey),
          "Не удалось назначить ⌥⌘Return. Проверьте занятые сочетания")
if testing {
    // Exercise routing without opening the live calendar or simulating keystrokes.
    var sample: EventRef?
    requireOK(CreateEvent(nil, event.eventClass, event.eventKind, 0, 0, &sample), "CreateEvent")
    var payload = identifier
    requireOK(SetEventParameter(sample, EventParamName(kEventParamDirectObject),
                                EventParamType(typeEventHotKeyID),
                                MemoryLayout<EventHotKeyID>.size, &payload), "Payload")
    requireOK(SendEventToEventTarget(sample, GetApplicationEventTarget()), "Routing")
    ReleaseEvent(sample)
    precondition(received)
    requireOK(UnregisterEventHotKey(hotKey), "Release")
    print("Registered ⌥⌘Return, routed synthetic event and released hotkey")
} else {
    print("Hourzo · ⌥⌘Return для новой задачи. Ctrl+C для выхода.")
    if preview {
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) {
            print("No global hotkey event within 60 seconds")
            exit(2)
        }
    }
    app.run()
}
