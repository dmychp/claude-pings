// screen-fx — a soft light along the edges of the screen under the mouse, in the color of the
// verdict. Brightest in the top right corner, where the card lands, so it leads the eye there.
// Click-through, never takes focus, quits by itself.
//
//   screen-fx --status done|partial|input|failed|break [--seconds 1.8]

import Cocoa

var args: [String: String] = [:]
var argv = CommandLine.arguments.dropFirst()
while let key = argv.popFirst() { args[key] = argv.popFirst() ?? "" }
let seconds = Double(args["--seconds"] ?? "") ?? 1.8

// The card's colors, a step brighter: light needs more life than paint.
let color: (r: Double, g: Double, b: Double) = {
    switch args["--status"] {
    case "done":    return (126, 178, 108)
    case "partial": return (232, 164, 62)
    case "input":   return (98, 160, 224)
    case "failed":  return (218, 88, 68)
    case "break":   return (160, 142, 200)
    default:        return (176, 172, 160)
    }
}()

// A premultiplied RGBA image, transparent except for the edges.
func renderGlow(width w: Int, height h: Int) -> CGImage? {
    var px = [UInt8](repeating: 0, count: w * h * 4)
    let depth = Double(min(w, h)) * 0.11, diagonal = hypot(Double(w), Double(h))
    func light(_ d: Int) -> Double { pow(max(0, 1 - Double(d) / depth), 3) }   // 1 at the edge, 0 past the depth
    let across = (0..<w).map { light(min($0, w - 1 - $0)) }
    for y in 0..<h {
        let down = light(min(y, h - 1 - y))
        for x in 0..<w where down > 0 || across[x] > 0 {
            let glow = 1 - (1 - across[x]) * (1 - down)                 // two edges melt into each other
            let far = hypot(Double(w - x), Double(y)) / diagonal        // 0 at the top right corner, 1 opposite
            let a = 180 * glow * (1 - 0.7 * far)
            let i = (y * w + x) * 4
            px[i] = UInt8(color.r * a / 255); px[i + 1] = UInt8(color.g * a / 255); px[i + 2] = UInt8(color.b * a / 255); px[i + 3] = UInt8(a)
        }
    }
    return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4,
                   space: CGColorSpace(name: CGColorSpace.sRGB)!,
                   bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                   provider: CGDataProvider(data: Data(px) as CFData)!, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

let mouse = NSEvent.mouseLocation
let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main ?? NSScreen.screens[0]
let frame = screen.frame

let window = NSWindow(contentRect: frame, styleMask: .borderless, backing: .buffered, defer: false)
window.isOpaque = false
window.backgroundColor = .clear
window.hasShadow = false
window.ignoresMouseEvents = true
window.level = .screenSaver
window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
window.isReleasedWhenClosed = false

// Rendered at point size (the glow is soft, upscaling to Retina is invisible).
let view = NSView(frame: NSRect(origin: .zero, size: frame.size))
view.wantsLayer = true
view.layer?.contents = renderGlow(width: Int(frame.width), height: Int(frame.height))
view.layer?.contentsGravity = .resize
window.contentView = view
window.setFrame(frame, display: false)
window.alphaValue = 0
window.orderFrontRegardless()

let t0 = Date()
Timer.scheduledTimer(withTimeInterval: 1.0 / 60, repeats: true) { _ in
    let t = Date().timeIntervalSince(t0) / max(0.6, seconds)
    if t >= 1 { exit(0) }
    let k = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8   // quick in, long breath out
    window.alphaValue = k * k * (3 - 2 * k)
}
app.run()
