// SPDX-License-Identifier: GPL-3.0-only
// A tiny HTTP server on 127.0.0.1 for the bundled front end. Pages served from the loopback address are a secure
// context, which AudioWorklet needs, and nothing leaves the device. GET and HEAD only, one request a connection.
//   /...                 a file under Web/
//   /__native/flash      the saved flash (Documents/Skiff flash.json), or {} when there is none

import Foundation
import Network

final class LocalServer {
    let root: URL
    let flashURL: URL
    private(set) var port: UInt16 = 0
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "fm1skiff.server", qos: .userInitiated)

    /// A fixed port keeps the page's origin, and so its web storage, the same from launch to launch.
    static let preferredPort: UInt16 = 47_821

    init(root: URL, flashURL: URL) {
        self.root = root.standardizedFileURL
        self.flashURL = flashURL
    }

    func start(_ done: @escaping (Result<UInt16, Error>) -> Void) {
        listen(on: Self.preferredPort) { [weak self] result in
            switch result {
            case .success: done(result)
            case .failure:
                self?.listen(on: 0, done)                           // taken: any free port
            }
        }
    }

    private func listen(on port: UInt16, _ done: @escaping (Result<UInt16, Error>) -> Void) {
        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback),
                                                                port: NWEndpoint.Port(rawValue: port) ?? .any)
            let listener = try NWListener(using: params)
            var finished = false
            listener.stateUpdateHandler = { [weak self, weak listener] state in
                guard !finished else { return }
                switch state {
                case .ready:
                    finished = true
                    let actual = listener?.port?.rawValue ?? port
                    self?.port = actual
                    done(.success(actual))
                case .failed(let error):
                    finished = true
                    listener?.cancel()
                    done(.failure(error))
                default:
                    break
                }
            }
            listener.newConnectionHandler = { [weak self] connection in self?.serve(connection) }
            self.listener = listener
            listener.start(queue: queue)
        } catch {
            done(.failure(error))
        }
    }

    // MARK: one connection

    private func serve(_ connection: NWConnection) {
        connection.start(queue: queue)
        receive(connection, buffer: Data())
    }

    private func receive(_ connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] data, _, isComplete, error in
            guard let self else { connection.cancel(); return }
            var buffer = buffer
            if let data { buffer.append(data) }
            if let end = buffer.range(of: Data("\r\n\r\n".utf8)) {
                self.respond(connection, head: buffer.subdata(in: buffer.startIndex..<end.lowerBound))
            } else if isComplete || error != nil || buffer.count > 65_536 {
                connection.cancel()
            } else {
                self.receive(connection, buffer: buffer)
            }
        }
    }

    private func respond(_ connection: NWConnection, head: Data) {
        let requestLine = String(decoding: head, as: UTF8.self).components(separatedBy: "\r\n").first ?? ""
        let parts = requestLine.split(separator: " ")
        guard parts.count >= 2 else { return send(connection, status: "400 Bad Request", type: "text/plain", body: Data()) }
        let method = String(parts[0])
        guard method == "GET" || method == "HEAD" else {
            return send(connection, status: "405 Method Not Allowed", type: "text/plain", body: Data())
        }
        let target = String(parts[1])
        let rawPath = target.split(separator: "?", maxSplits: 1).first.map(String.init) ?? "/"
        let path = rawPath.removingPercentEncoding ?? rawPath

        if path == "/__native/flash" {
            let body = (try? Data(contentsOf: flashURL)) ?? Data("{}".utf8)
            return send(connection, status: "200 OK", type: "application/json", body: body, head: method == "HEAD")
        }

        var relative = path.hasPrefix("/") ? String(path.dropFirst()) : path
        if relative.isEmpty || relative.hasSuffix("/") { relative += "index.html" }
        let file = root.appendingPathComponent(relative).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), !relative.contains(".."),
              let body = try? Data(contentsOf: file) else {
            return send(connection, status: "404 Not Found", type: "text/plain", body: Data("Not found".utf8))
        }
        send(connection, status: "200 OK", type: Self.mimeType(for: file.pathExtension), body: body, head: method == "HEAD")
    }

    private func send(_ connection: NWConnection, status: String, type: String, body: Data, head: Bool = false) {
        var header = "HTTP/1.1 \(status)\r\n"
        header += "Content-Type: \(type)\r\n"
        header += "Content-Length: \(body.count)\r\n"
        header += "Cache-Control: no-store\r\n"
        header += "Cross-Origin-Opener-Policy: same-origin\r\n"
        header += "Connection: close\r\n\r\n"
        var out = Data(header.utf8)
        if !head { out.append(body) }
        connection.send(content: out, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }

    static func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "wasm": return "application/wasm"
        case "json": return "application/json"
        case "webmanifest": return "application/manifest+json"
        case "png": return "image/png"
        case "svg": return "image/svg+xml"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}
