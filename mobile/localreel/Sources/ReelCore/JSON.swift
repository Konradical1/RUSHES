import Foundation

// MARK: - JSONValue

/// Any JSON value. Used for the engine's loose fields and for every key a typed struct does not name (`Open.extra`).
public enum JSONValue: Codable, Equatable, Hashable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        // String before Double: with ReelJSON's decoder a string "Infinity" would otherwise turn into a number.
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let d = try? c.decode(Double.self) { self = .number(d) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let d): try c.encode(d)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    public var isNull: Bool { self == .null }
    public var bool: Bool? { if case .bool(let b) = self { return b }; return nil }
    public var string: String? { if case .string(let s) = self { return s }; return nil }
    public var array: [JSONValue]? { if case .array(let a) = self { return a }; return nil }
    public var object: [String: JSONValue]? { if case .object(let o) = self { return o }; return nil }
    /// A number, or the engine's dump of a non-finite one ("Infinity", "-Infinity", "NaN": lib/dump.mjs plain()).
    public var double: Double? {
        switch self {
        case .number(let d): return d
        case .string("Infinity"): return .infinity
        case .string("-Infinity"): return -.infinity
        case .string("NaN"): return .nan
        default: return nil
        }
    }
    public var int: Int? { double.flatMap { $0.isFinite ? Int(exactly: $0.rounded()) : nil } }

    public subscript(key: String) -> JSONValue? {
        get { object?[key] }
        set {
            var o = object ?? [:]
            o[key] = newValue
            self = .object(o)
        }
    }
    public subscript(index: Int) -> JSONValue? {
        guard let a = array, a.indices.contains(index) else { return nil }
        return a[index]
    }

    /// Any Encodable as a JSONValue (through ReelJSON, so non-finite numbers survive).
    public init<T: Encodable>(encoding value: T) throws {
        self = try ReelJSON.decoder().decode(JSONValue.self, from: ReelJSON.encoder().encode(value))
    }
    /// This value decoded as a typed value.
    public func decode<T: Decodable>(as type: T.Type = T.self) throws -> T {
        try ReelJSON.decoder().decode(T.self, from: ReelJSON.encoder().encode(self))
    }
}

extension JSONValue: ExpressibleByNilLiteral, ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral,
    ExpressibleByStringLiteral, ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral {
    public init(nilLiteral: ()) { self = .null }
    public init(booleanLiteral value: Bool) { self = .bool(value) }
    public init(integerLiteral value: Int) { self = .number(Double(value)) }
    public init(floatLiteral value: Double) { self = .number(value) }
    public init(stringLiteral value: String) { self = .string(value) }
    public init(arrayLiteral elements: JSONValue...) { self = .array(elements) }
    public init(dictionaryLiteral elements: (String, JSONValue)...) { self = .object(Dictionary(elements, uniquingKeysWith: { $1 })) }
}

// MARK: - ReelJSON

/// The one JSON setup every module uses with the engine's data: non-finite numbers as the engine dumps them, sorted keys, no escaped slashes.
public enum ReelJSON {
    public static func decoder() -> JSONDecoder {
        let d = JSONDecoder()
        d.nonConformingFloatDecodingStrategy = .convertFromString(positiveInfinity: "Infinity", negativeInfinity: "-Infinity", nan: "NaN")
        return d
    }
    public static func encoder(pretty: Bool = false) -> JSONEncoder {
        let e = JSONEncoder()
        e.nonConformingFloatEncodingStrategy = .convertToString(positiveInfinity: "Infinity", negativeInfinity: "-Infinity", nan: "NaN")
        e.outputFormatting = pretty ? [.sortedKeys, .withoutEscapingSlashes, .prettyPrinted] : [.sortedKeys, .withoutEscapingSlashes]
        return e
    }
    public static func read<T: Decodable>(_ type: T.Type, from url: URL) throws -> T {
        try decoder().decode(T.self, from: Data(contentsOf: url))
    }
    public static func write<T: Encodable>(_ value: T, to url: URL, pretty: Bool = true) throws {
        try encoder(pretty: pretty).encode(value).write(to: url, options: .atomic)
    }
}

// MARK: - Open: a typed struct that keeps every key it does not name

/// A coding key for any string.
public struct AnyKey: CodingKey, Hashable {
    public var stringValue: String
    public var intValue: Int? { nil }
    public init(_ s: String) { stringValue = s }
    public init?(stringValue: String) { self.stringValue = stringValue }
    public init?(intValue: Int) { return nil }
}

/// The engine's objects are loose: steps add keys, genres add keys, a key may be `null` on purpose (`look.cardUnder === null`).
/// `Open<Fields>` decodes the typed `Fields` (synthesized Codable, property names = JSON keys) and keeps everything else in `extra`, so an
/// object Swift hands back to the JS engine has every key it came with. Fields are read and written straight through:
/// `shot.dur`, `shot.dur = 2`, `shot.extra["newKey"]`. Build one with `Shot(.init(kind: "video", ...))`.
///
/// Rules (kept by the round-trip test): `extra` holds the keys `Fields` does not declare, and the declared keys whose value was `null`
/// (decoded as nil, re-emitted as null unless Swift sets a value). On encoding a declared key wins over `extra`.
@dynamicMemberLookup
public struct Open<Fields: Codable>: Codable {
    public var fields: Fields
    public var extra: [String: JSONValue]

    public init(_ fields: Fields, extra: [String: JSONValue] = [:]) {
        self.fields = fields
        self.extra = extra
    }

    public subscript<T>(dynamicMember key: WritableKeyPath<Fields, T>) -> T {
        get { fields[keyPath: key] }
        set { fields[keyPath: key] = newValue }
    }

    public init(from decoder: Decoder) throws {
        fields = try Fields(from: decoder)
        let known = Set(Mirror(reflecting: fields).children.compactMap(\.label)) // synthesized keys are the property names
        let c = try decoder.container(keyedBy: AnyKey.self)
        var extra: [String: JSONValue] = [:]
        for k in c.allKeys {
            if !known.contains(k.stringValue) { extra[k.stringValue] = try c.decode(JSONValue.self, forKey: k) }
            else if try c.decodeNil(forKey: k) { extra[k.stringValue] = .null }
        }
        self.extra = extra
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: AnyKey.self)
        for (k, v) in extra { try c.encode(v, forKey: AnyKey(k)) }
        try fields.encode(to: encoder) // same keyed container: a declared key overwrites a null kept in extra
    }
}

extension Open: Equatable where Fields: Equatable {}
extension Open: Sendable where Fields: Sendable {}

/// Any `Open` value, whatever its fields (to look for extra keys without knowing the type).
public protocol HasExtra {
    var extra: [String: JSONValue] { get }
}
extension Open: HasExtra {}

/// Every key kept in an `extra` anywhere inside `value` (nulls of declared keys left out), as "Type.key" -> count.
/// What the typed structs do not name yet: the round-trip test prints it.
public func extraKeys(in value: Any) -> [String: Int] {
    var out: [String: Int] = [:]
    func walk(_ v: Any) {
        if let o = v as? HasExtra {
            let name = "\(type(of: v))".replacingOccurrences(of: "Open<", with: "").replacingOccurrences(of: "Fields>", with: "")
            for (k, x) in o.extra where x != .null { out["\(name).\(k)", default: 0] += 1 }
        }
        for child in Mirror(reflecting: v).children { walk(child.value) }
    }
    walk(value)
    return out
}
