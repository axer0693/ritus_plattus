# Ritusplattus

Use an Android tablet as a wireless drawing tablet for a Windows computer. Pen input, including pressure, is sent over the local Wi-Fi network; on Windows it is injected as a synthetic pen. The tablet also has left- and right-click buttons.

## Disclaimer of AI use
This project is entierly made with agentic AI (except this sentence). The purpose of this project is for me (the author) to experiment and learn how to work with agentic AI. Version 1 was done using GitHub Copilot. The prompts used can be found in [prompts.md](prompts.md)


## Requirements

- Windows 10 version 1809 or newer, with Windows PowerShell 5.1.
- Node.js 18 or newer on the Windows computer.
- An Android tablet and Windows computer on the same trusted Wi-Fi network.
- A tablet browser that supports Pointer Events. Use an active stylus for pressure sensitivity.

## Start the Windows receiver

1. In this folder, run `npm install`.
2. Run `npm start`.
3. If Windows Firewall asks, allow Node.js on private networks only.
4. Open one of the displayed `http://...` addresses in the tablet browser.
5. Enter the pairing code shown in the receiver window and tap **Anslut**.

Keep the receiver window open while using the tablet. The six-character pairing code changes each time the receiver starts. Only one tablet can control the computer at a time.

## Use

- Hover the active stylus to move the Windows cursor without clicking. Press and drag to draw; Windows receives pen pressure when the stylus reports it. A quick double-tap (within 350 ms) performs a right-click; a short single tap is delayed while the app checks for a second tap.
- Use **Vänsterklick** and **Högerklick** to click at the current cursor position.
- Choose **Direkt** to map tablet positions to matching desktop positions, or **Relativ** to move from the cursor's current position by a scaled amount.
- Finger movement moves the cursor without clicking or providing pen pressure. Drag with two fingers to scroll vertically.

In direct mode, the drawing area maps to the full Windows virtual desktop, including multiple monitors. In relative mode, stylus and finger movement accumulates from the current cursor position. Drawing applications must support Windows Ink synthetic pen input to use pressure; some applications or older WinTab-only configurations may ignore it.

The connection is limited to the local network and requires a pairing code. Use it only on a trusted network.

## Tests

Run `npm test` to check pointer gestures and input validation.
