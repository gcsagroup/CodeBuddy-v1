import Foundation
import Security

@main
struct CredentialHelper {
    struct Request: Decodable { let action: String; let value: String }
    struct Batch: Decodable { let action: String; let values: [String] }
    static func main() {
        do {
            if Array(CommandLine.arguments.dropFirst()) == ["--self-test"] {
                try CredentialVerification.run()
                print("{\"passed\":true,\"isolatedKeychain\":true}")
                return
            }
            let args = Array(CommandLine.arguments.dropFirst())
            guard args.isEmpty || args == ["--batch"] || args == ["--batch", "--background"] else {
                throw CredentialFailure.invalidInput
            }
            if args.last == "--background" {
                // The existing login (file-based) keychain uses the process-level
                // Security switch. This process handles just one bounded batch.
                guard SecKeychainSetUserInteractionAllowed(false) == errSecSuccess else { exit(77) }
            }
            // Bound input before decoding, including JSON escaping overhead.
            var input = Data()
            while let chunk = try FileHandle.standardInput.read(upToCount: 65536), !chunk.isEmpty {
                input.append(chunk)
                guard input.count <= CredentialCodec.maximumBytes * 6 + 1024 else { throw CredentialFailure.invalidInput }
            }
            // Select at compile time. Never fall back to a different build's key on a miss.
            #if CODEBUDDY_RELEASE
            let service = "local.codebuddy.credentials.v1"
            #else
            let service = "local.codebuddy.credentials.preview.v1"
            #endif
            let codec = CredentialCodec(store: KeychainMasterKeyStore(service: service))
            if args.isEmpty {
                let request = try JSONDecoder().decode(Request.self, from: input)
                let value = try codec.transform(action: request.action, value: request.value)
                FileHandle.standardOutput.write(try JSONEncoder().encode(value))
            } else {
                let request = try JSONDecoder().decode(Batch.self, from: input)
                let values = try codec.transformBatch(action: request.action, values: request.values)
                FileHandle.standardOutput.write(try JSONEncoder().encode(values))
            }
        } catch CredentialFailure.keychain(let status) where
                    [errSecUserCanceled, errSecAuthFailed, errSecInteractionNotAllowed].contains(status) {
            exit(77)
        } catch {
            // Never serialize OS errors, input or secret material.
            FileHandle.standardError.write(Data("Mac credential protection failed\n".utf8))
            exit(1)
        }
    }
}
