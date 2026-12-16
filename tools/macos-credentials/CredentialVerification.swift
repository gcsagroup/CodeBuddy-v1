import Foundation
import Security

enum CredentialVerification {
    static func require(_ condition: @autoclosure () throws -> Bool) throws {
        if try !condition() { throw CredentialFailure.invalidInput }
    }
    static func rejects(_ operation: () throws -> Void) throws {
        do { try operation() } catch { return }
        throw CredentialFailure.invalidInput
    }
    static func run() throws {
        // Unique test service; never delete or inspect the product's key item.
        let service = "local.codebuddy.credentials.test." + UUID().uuidString
        let store = KeychainMasterKeyStore(service: service)
        defer { SecItemDelete([kSecClass as String: kSecClassGenericPassword,
                               kSecAttrService as String: service] as CFDictionary) }
        let codec = CredentialCodec(store: store)
        try rejects { _ = try store.key(create: false) }
        final class CountedStore: MasterKeyStore {
            let base: KeychainMasterKeyStore
            var requests: [Bool] = []
            init(_ base: KeychainMasterKeyStore) { self.base = base }
            func key(create: Bool) throws -> Data {
                requests.append(create)
                return try base.key(create: create)
            }
        }
        let counted = CountedStore(store)
        let batched = CredentialCodec(store: counted)
        try require(try batched.transformBatch(action: "unprotect", values: ["bad"]) == [nil])
        try require(counted.requests.isEmpty)
        let samples = ["fixture-only", "繁體 简体 🔑 café", "  fixture\r\nsecond line\t ", ""]
        for sample in samples {
            let encrypted = try codec.transform(action: "protect", value: sample)
            let reopened = CredentialCodec(store: KeychainMasterKeyStore(service: service))
            try require(try reopened.transform(action: "unprotect", value: encrypted) == sample)
            var bytes = Data(base64Encoded: encrypted)!
            bytes[bytes.count - 1] ^= 1
            try rejects { _ = try codec.transform(action: "unprotect", value: bytes.base64EncodedString()) }
        }
        let legacy = try codec.transform(action: "protect", value: "legacy")
        let protected = try batched.transformBatch(action: "protect", values: samples).compactMap { $0 }
        try require(protected.count == samples.count && counted.requests == [true])
        var damaged = Data(base64Encoded: legacy)!
        damaged[damaged.count - 1] ^= 1
        let opened = try batched.transformBatch(action: "unprotect",
            values: [legacy, damaged.base64EncodedString(), "bad"] + protected)
        try require(opened == ["legacy", nil, nil] + samples.map { Optional($0) })
        try require(counted.requests == [true, false])
        try require(try codec.transform(action: "unprotect", value: protected[0]) == samples[0])
        try rejects { _ = try batched.transformBatch(action: "protect", values: Array(repeating: "x", count: 33)) }
        try require(try store.key(create: true) == store.key(create: false))
        try rejects { _ = try codec.transform(action: "unprotect", value: "invalid-fixture") }
        try rejects { _ = try codec.transform(action: "unknown", value: "fixture") }
        let sealed = try codec.transform(action: "protect", value: "fixture-only")
        let missing = CredentialCodec(store: KeychainMasterKeyStore(service: service + ".missing"))
        try rejects { _ = try missing.transform(action: "unprotect", value: sealed) }
        try rejects { _ = try missing.store.key(create: false) }
        let removed = SecItemDelete([kSecClass as String: kSecClassGenericPassword,
                                     kSecAttrService as String: service] as CFDictionary)
        guard removed == errSecSuccess else { throw CredentialFailure.keychain(removed) }
        try rejects { _ = try store.key(create: false) }
    }
}
