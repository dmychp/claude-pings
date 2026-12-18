// cc-popup — the card shown by notify-done.mjs when a Claude Code session stops.
//
//   ╭──────────────────────────────────────╮
//   │ ╭────╮  Session title                │   tile   the verdict: a color and a hand-drawn sign
//   │ │ ✓  │  What happened, in one line   │   footer project · time spent; on hover, where a
//   │ ╰────╯  project · 4 min              │          click will take you
//   ╰──────────────────────────────────────╯
//
// A click runs --on-click and closes the card. Escape closes every open card (a Carbon hot key:
// no Accessibility permission, and the key does not reach the focused app). The clock pauses
// under the mouse. Cards from several sessions stack down the right edge and close ranks when
// one leaves.
//
//   cc-popup --title T --summary S --meta M --status done|partial|input|failed|break
//            [--seconds 60] [--sound FILE] [--click-label TEXT] [--on-click '["exe","arg",…]']

import Carbon
import Cocoa
import QuartzCore

// MARK: - Arguments

var args: [String: String] = [:]
var argv = CommandLine.arguments.dropFirst()
while let key = argv.popFirst() { args[key] = argv.popFirst() ?? "" }
func arg(_ name: String) -> String { args["--" + name] ?? "" }

let seconds = Double(arg("seconds")) ?? 60
let clickCommand = (try? JSONDecoder().decode([String].self, from: Data(arg("on-click").utf8))) ?? []

// MARK: - The verdict: a word, a color, a sign

func rgb(_ hex: Int) -> NSColor {
    NSColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
}

let ivory = rgb(0xFAF9F5), ink = rgb(0x1F1E1D)

func adaptive(light: NSColor, dark: NSColor) -> NSColor {
    NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? dark : light }
}

struct Verdict { let word: String, color: NSColor, sign: (CGMutablePath) -> Void }

// Signs are drawn on a 42-point tile, y up, as strokes a pen would make.
let verdict: Verdict = {
    switch arg("status") {
    case "done":
        return Verdict(word: "Done", color: rgb(0x6B8F5E)) { p in
            p.move(to: CGPoint(x: 12.6, y: 21.4))
            p.addCurve(to: CGPoint(x: 18.4, y: 14.3), control1: CGPoint(x: 14.9, y: 19.6), control2: CGPoint(x: 16.9, y: 17.2))
            p.addCurve(to: CGPoint(x: 29.8, y: 28.2), control1: CGPoint(x: 20.6, y: 19.4), control2: CGPoint(x: 24.8, y: 24.6))
        }
    case "partial":   // a circle not yet closed; Tile adds the faint rest
        return Verdict(word: "Partly done", color: rgb(0xC98A2E)) { p in
            p.addArc(center: CGPoint(x: 21, y: 21), radius: 8.6, startAngle: .pi * 0.5, endAngle: -.pi * 0.86, clockwise: true)
        }
    case "input":     // a prompt waiting for you; Tile adds the caret
        return Verdict(word: "Needs you", color: rgb(0x5688BD)) { p in
            p.move(to: CGPoint(x: 13.2, y: 27.6))
            p.addCurve(to: CGPoint(x: 19.6, y: 21.2), control1: CGPoint(x: 15.6, y: 25.6), control2: CGPoint(x: 17.9, y: 23.4))
            p.addCurve(to: CGPoint(x: 13.4, y: 14.6), control1: CGPoint(x: 17.8, y: 18.8), control2: CGPoint(x: 15.7, y: 16.6))
        }
    case "failed":
        return Verdict(word: "Failed", color: rgb(0xB9503F)) { p in
            p.move(to: CGPoint(x: 14.4, y: 27.8))
            p.addCurve(to: CGPoint(x: 27.8, y: 14.2), control1: CGPoint(x: 18.4, y: 23.2), control2: CGPoint(x: 23.0, y: 18.2))
            p.move(to: CGPoint(x: 27.4, y: 28.0))
            p.addCurve(to: CGPoint(x: 14.2, y: 14.5), control1: CGPoint(x: 23.6, y: 22.6), control2: CGPoint(x: 18.8, y: 18.4))
        }
    case "break":     // pause
        return Verdict(word: "Break", color: rgb(0x8A7BA8)) { p in
            for x in [16.8, 25.2] { p.move(to: CGPoint(x: x, y: 27.6)); p.addLine(to: CGPoint(x: x + 0.3, y: 14.4)) }
        }
    default:          // no verdict: …
        return Verdict(word: "Finished", color: rgb(0x87857C)) { p in
            for x in [13.6, 21.0, 28.4] { p.move(to: CGPoint(x: x, y: 21)); p.addLine(to: CGPoint(x: x + 0.01, y: 21)) }
        }
    }
}()

let calm = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion

final class Tile: NSView {
    static let side: CGFloat = 42
    private let sign = CAShapeLayer(), extra = CAShapeLayer()

    init() {
        super.init(frame: .zero)
        wantsLayer = true
        layer!.backgroundColor = verdict.color.cgColor
        layer!.cornerRadius = cardRadius - pad    // concentric with the card
        layer!.cornerCurve = .continuous
        sign.path = { let p = CGMutablePath(); verdict.sign(p); return p }()
        switch arg("status") {
        case "input":     // the caret after the prompt
            let p = CGMutablePath()
            p.move(to: CGPoint(x: 22.6, y: 14.4)); p.addLine(to: CGPoint(x: 29.4, y: 14.6))
            extra.path = p
        case "partial":   // the rest of the circle
            extra.path = CGPath(ellipseIn: CGRect(x: 12.4, y: 12.4, width: 17.2, height: 17.2), transform: nil)
            extra.opacity = 0.35
        default: break
        }
        for shape in [extra, sign] {
            shape.strokeColor = ivory.cgColor
            shape.fillColor = nil
            shape.lineWidth = 3
            shape.lineCap = .round
            shape.lineJoin = .round
            layer!.addSublayer(shape)
        }
        translatesAutoresizingMaskIntoConstraints = false
        widthAnchor.constraint(equalToConstant: Self.side).isActive = true
        heightAnchor.constraint(equalToConstant: Self.side).isActive = true
    }
    required init?(coder: NSCoder) { fatalError() }

    func draw() {
        guard !calm else { return }
        let pen = CABasicAnimation(keyPath: "strokeEnd")
        pen.fromValue = 0
        pen.duration = 0.42
        pen.beginTime = CACurrentMediaTime() + 0.28
        pen.fillMode = .backwards
        pen.timingFunction = CAMediaTimingFunction(controlPoints: 0.5, 0, 0.2, 1)
        sign.add(pen, forKey: "pen")

        guard arg("status") == "input" else { return }
        let blink = CAKeyframeAnimation(keyPath: "opacity")   // the rhythm of a real text cursor
        blink.values = [1, 1, 0, 0, 1]
        blink.keyTimes = [0, 0.5, 0.58, 0.92, 1]
        blink.duration = 1.1
        blink.repeatCount = .infinity
        extra.add(blink, forKey: "blink")
    }
}

// MARK: - Layout

let cardWidth: CGFloat = 372, cardRadius: CGFloat = 25, pad: CGFloat = 14, gap: CGFloat = 12
let margin: CGFloat = 12              // clear space around the card, for the close button
let textWidth = cardWidth - pad - Tile.side - gap - pad - 2

func text(_ s: String, _ font: NSFont, _ color: NSColor, lines: Int = 1) -> NSTextField {
    let l = lines == 1 ? NSTextField(labelWithString: s) : NSTextField(wrappingLabelWithString: s)
    l.font = font
    l.textColor = color
    l.maximumNumberOfLines = lines
    l.lineBreakMode = lines == 1 ? .byTruncatingTail : .byWordWrapping
    l.cell?.truncatesLastVisibleLine = true
    l.preferredMaxLayoutWidth = textWidth
    l.isSelectable = false
    l.translatesAutoresizingMaskIntoConstraints = false
    l.widthAnchor.constraint(equalToConstant: textWidth).isActive = true
    return l
}

func serif(_ size: CGFloat, _ weight: NSFont.Weight) -> NSFont {   // New York, the system serif
    let f = NSFont.systemFont(ofSize: size, weight: weight)
    return f.fontDescriptor.withDesign(.serif).flatMap { NSFont(descriptor: $0, size: size) } ?? f
}

// The verdict's color, deepened on light paper and lifted on dark, so the word stays readable.
let wordColor = adaptive(light: verdict.color.blended(withFraction: 0.28, of: .black)!, dark: verdict.color.blended(withFraction: 0.4, of: .white)!)
let titleColor = adaptive(light: ink, dark: ivory)
let summaryColor = adaptive(light: ink.withAlphaComponent(0.78), dark: ivory.withAlphaComponent(0.8))
let footColor = adaptive(light: ink.withAlphaComponent(0.64), dark: ivory.withAlphaComponent(0.6))

func footer() -> NSTextField {
    let font = NSFont.systemFont(ofSize: 11, weight: .medium)
    let l = text("", font, footColor)
    let s = NSMutableAttributedString(string: verdict.word, attributes: [.font: NSFont.systemFont(ofSize: 11, weight: .semibold), .foregroundColor: wordColor])
    if !arg("meta").isEmpty {
        s.append(NSAttributedString(string: " · " + arg("meta"), attributes: [.font: font, .foregroundColor: footColor]))
    }
    l.attributedStringValue = s
    l.lineBreakMode = .byTruncatingTail
    return l
}

final class Paper: NSView {
    override var wantsUpdateLayer: Bool { true }
    override func updateLayer() {
        layer!.backgroundColor = adaptive(light: ivory.withAlphaComponent(0.5), dark: ink.withAlphaComponent(0.45)).cgColor
        layer!.borderColor = adaptive(light: ink.withAlphaComponent(0.06), dark: ivory.withAlphaComponent(0.14)).cgColor
        layer!.borderWidth = 0.5
        layer!.cornerRadius = cardRadius
        layer!.cornerCurve = .continuous
    }
}

// The card and its close button. Handles the mouse for both.
final class Root: NSView {
    let tile = Tile(), foot = footer()
    let hint = text(arg("click-label") + " ↗", .systemFont(ofSize: 11, weight: .semibold), titleColor)
    let close = NSImageView()
    let content = Paper()
    private(set) var card: NSView!
    private var hovering = false

    init() {
        super.init(frame: .zero)
        let title = text(arg("title"), serif(15.5, .medium), titleColor)
        let summary = text(arg("summary"), .systemFont(ofSize: 13), summaryColor, lines: 3)
        let rows = [title, summary, foot].filter { !$0.stringValue.isEmpty }
        let column = NSStackView(views: rows)
        column.orientation = .vertical
        column.alignment = .leading
        column.spacing = 3
        if rows.count > 1 { column.setCustomSpacing(7, after: rows[rows.count - 2]) }
        column.translatesAutoresizingMaskIntoConstraints = false
        hint.alphaValue = 0
        [tile, column, hint].forEach(content.addSubview)
        NSLayoutConstraint.activate([
            tile.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: pad),
            tile.topAnchor.constraint(equalTo: content.topAnchor, constant: pad),
            tile.bottomAnchor.constraint(lessThanOrEqualTo: content.bottomAnchor, constant: -pad),
            column.leadingAnchor.constraint(equalTo: tile.trailingAnchor, constant: gap),
            column.topAnchor.constraint(equalTo: content.topAnchor, constant: pad - 1),
            column.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -pad),
            hint.leadingAnchor.constraint(equalTo: foot.leadingAnchor),
            hint.centerYAnchor.constraint(equalTo: foot.centerYAnchor),
        ])
        let h = ceil(content.fittingSize.height)
        setFrameSize(NSSize(width: cardWidth + 2 * margin, height: h + 2 * margin))

        card = Self.glass(content)
        card.frame = NSRect(x: margin, y: margin, width: cardWidth, height: h)
        addSubview(card)

        close.image = NSImage(systemSymbolName: "xmark.circle.fill", accessibilityDescription: "Close")?
            .withSymbolConfiguration(.init(pointSize: 19, weight: .regular).applying(.init(paletteColors: [ivory, rgb(0x5E5C55)])))
        close.frame = NSRect(x: margin - 7, y: margin + h - 15, width: 22, height: 22)
        close.alphaValue = 0
        addSubview(close)

        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel([verdict.word, arg("title"), arg("summary"), arg("click-label")].joined(separator: ". "))
    }
    required init?(coder: NSCoder) { fatalError() }

    // Liquid Glass with a wash of warm paper over it, so text stays readable on top of anything.
    // (The glass has a tint of its own, but it goes grey in a window that is never active.)
    static func glass(_ content: NSView) -> NSView {
        if #available(macOS 26.0, *) {
            let g = NSGlassEffectView()
            g.cornerRadius = cardRadius
            g.contentView = content
            return g
        }
        let v = NSVisualEffectView()
        v.material = .popover
        v.state = .active
        v.wantsLayer = true
        v.layer!.cornerRadius = cardRadius
        v.layer!.cornerCurve = .continuous
        v.layer!.masksToBounds = true
        content.frame = v.bounds
        content.autoresizingMask = [.width, .height]
        v.addSubview(content)
        return v
    }

    override func hitTest(_ point: NSPoint) -> NSView? { frame.contains(point) ? self : nil }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func accessibilityPerformPress() -> Bool { activate(); return true }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self))
    }
    override func mouseEntered(with event: NSEvent) { hover(true) }
    override func mouseExited(with event: NSEvent) { hover(false) }
    override func mouseDown(with event: NSEvent) { content.alphaValue = 0.6 }
    override func mouseUp(with event: NSEvent) {
        content.alphaValue = 1
        let p = convert(event.locationInWindow, from: nil)
        if close.frame.insetBy(dx: -3, dy: -3).contains(p) { dismiss() }
        else if card.frame.contains(p) { activate() }
    }

    private func hover(_ on: Bool) {
        guard on != hovering, !closing else { return }
        hovering = on
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.16
            close.animator().alphaValue = on ? 1 : 0
            guard !clickCommand.isEmpty else { return }
            hint.animator().alphaValue = on ? 1 : 0
            foot.animator().alphaValue = on ? 0 : 1
        }
        on ? pauseClock() : startClock(max(timeLeft, 3))
    }

    private func activate() {
        if let exe = clickCommand.first {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: exe)
            p.arguments = Array(clickCommand.dropFirst())
            try? p.run()
        }
        dismiss()
    }
}

// MARK: - The stack: one file per open card, "<screen> <height> <pid>", named by arrival time

let stackDir = NSTemporaryDirectory() + "claude-pings"
let me = String(format: "%020.6f-%d", Date().timeIntervalSince1970, getpid())

func joinStack(screen: CGDirectDisplayID, height: CGFloat) {
    try? FileManager.default.createDirectory(atPath: stackDir, withIntermediateDirectories: true)
    try? "\(screen) \(height) \(getpid())".write(toFile: "\(stackDir)/\(me)", atomically: true, encoding: .utf8)
}

func leaveStack() {
    unlink("\(stackDir)/\(me)")
    broadcast(reflowNote)
}

// How much room the cards above this one take on the same screen.
func heightAbove(screen: CGDirectDisplayID) -> CGFloat {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: stackDir))?.sorted() ?? []
    var sum: CGFloat = 0
    for name in names where name < me && !name.hasPrefix(".") {
        let f = (try? String(contentsOfFile: "\(stackDir)/\(name)", encoding: .utf8))?.split(separator: " ") ?? []
        guard f.count == 3, let h = Double(f[1]), let pid = Int32(f[2]) else { continue }
        if kill(pid, 0) != 0, errno == ESRCH { unlink("\(stackDir)/\(name)"); continue }   // crashed
        if f[0] == "\(screen)" { sum += h + 10 }
    }
    return sum
}

// MARK: - Talking to the other cards

let dismissNote = Notification.Name("local.claude.pings.dismiss"), reflowNote = Notification.Name("local.claude.pings.reflow")

func broadcast(_ name: Notification.Name) {
    DistributedNotificationCenter.default().postNotificationName(name, object: nil, userInfo: nil, deliverImmediately: true)
}

final class Listener: NSObject {
    @objc func onDismiss() { dismiss() }
    @objc func onReflow() { if !closing { place(animated: true) } }
}
let listener = Listener()
var escape: EventHotKeyRef?

func listen() {
    // deliverImmediately: these cards are never the active app, and macOS holds such messages back otherwise.
    for (name, action) in [(dismissNote, #selector(Listener.onDismiss)), (reflowNote, #selector(Listener.onReflow))] {
        DistributedNotificationCenter.default().addObserver(listener, selector: action, name: name, object: nil, suspensionBehavior: .deliverImmediately)
    }
    var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in broadcast(dismissNote); dismiss(); return noErr }, 1, &spec, nil, nil)
    RegisterEventHotKey(UInt32(kVK_Escape), 0, EventHotKeyID(signature: OSType(0x63637070), id: 1), GetApplicationEventTarget(), 0, &escape)
}

// MARK: - Life of a card

final class Panel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

let panel = Panel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
var screen: NSScreen!
var sound: NSSound?
var timer: Timer?, timeLeft = seconds, closing = false

func startClock(_ s: Double) {
    timer?.invalidate()
    timer = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { _ in dismiss() }
}

func pauseClock() {
    timeLeft = timer?.fireDate.timeIntervalSinceNow ?? 0
    timer?.invalidate()
}

func displayID(_ s: NSScreen) -> CGDirectDisplayID {
    s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID ?? 0
}

// Top right of the screen, below the cards that came earlier.
func restingFrame() -> NSRect {
    let area = screen.visibleFrame, size = panel.frame.size
    let y = area.maxY - 10 - heightAbove(screen: displayID(screen)) - size.height + margin
    return NSRect(x: area.maxX - 12 - size.width + margin, y: max(y, area.minY), width: size.width, height: size.height)
}

func animate(_ duration: Double, _ curve: CAMediaTimingFunction, _ changes: @escaping () -> Void, then: (() -> Void)? = nil) {
    NSAnimationContext.runAnimationGroup({ ctx in
        ctx.duration = duration
        ctx.timingFunction = curve
        changes()
    }, completionHandler: then)
}

let settle = CAMediaTimingFunction(controlPoints: 0.16, 1, 0.3, 1)

func place(animated: Bool) {
    let target = restingFrame()
    guard target != panel.frame else { return }
    animated ? animate(0.4, settle, { panel.animator().setFrame(target, display: true) }) : panel.setFrame(target, display: true)
}

func dismiss() {
    guard !closing else { return }
    closing = true
    timer?.invalidate()
    if let escape { UnregisterEventHotKey(escape) }   // the next Escape goes to the focused app again
    sound?.stop()
    leaveStack()
    animate(0.24, CAMediaTimingFunction(name: .easeIn), {
        panel.animator().alphaValue = 0
        if !calm { panel.animator().setFrame(panel.frame.offsetBy(dx: 60, dy: 0), display: true) }
    }, then: { exit(0) })
}

func show() {
    let root = Root()
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = true
    panel.level = .statusBar
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
    panel.hidesOnDeactivate = false
    panel.setContentSize(root.frame.size)
    panel.contentView = root

    let mouse = NSEvent.mouseLocation
    screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main ?? NSScreen.screens[0]
    joinStack(screen: displayID(screen), height: root.card.frame.height)

    let target = restingFrame()
    panel.setFrame(calm ? target : target.offsetBy(dx: 80, dy: 0), display: false)
    panel.alphaValue = 0
    panel.orderFrontRegardless()
    sound = arg("sound").isEmpty ? nil : NSSound(contentsOfFile: arg("sound"), byReference: true)
    sound?.play()
    animate(0.55, settle, {
        panel.animator().setFrame(target, display: true)
        panel.animator().alphaValue = 1
    })
    root.tile.draw()

    startClock(seconds)
    listen()
    DispatchQueue.main.asyncAfter(deadline: .now() + 600) { dismiss() }   // even if the mouse is parked on it
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
DispatchQueue.main.async { show() }
app.run()
