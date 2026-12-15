import Foundation
import CoreAudio

func outputNumber(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector,
            scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> UInt32? {
    var address = AudioObjectPropertyAddress(mSelector: selector, mScope: scope,
                                             mElement: kAudioObjectPropertyElementMain)
    guard AudioObjectHasProperty(object, &address) else { return nil }
    var value: UInt32 = 0
    var size = UInt32(MemoryLayout<UInt32>.size)
    let status = withUnsafeMutablePointer(to: &value) { pointer in
        AudioObjectGetPropertyData(object, &address, 0, nil, &size, pointer)
    }
    guard status == noErr else { return nil }
    return value
}

func outputName(_ object: AudioObjectID) -> String? {
    var address = AudioObjectPropertyAddress(mSelector: kAudioObjectPropertyName,
        mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var value: CFString = "" as CFString
    var size = UInt32(MemoryLayout<CFString>.size)
    let status = withUnsafeMutablePointer(to: &value) { pointer in
        AudioObjectGetPropertyData(object, &address, 0, nil, &size, pointer)
    }
    guard status == noErr else { return nil }
    return value as String
}

func outputFourCC(_ number: UInt32) -> String {
    String(bytes: [24, 16, 8, 0].map { UInt8((number >> $0) & 255) }, encoding: .ascii) ?? "unknown"
}


func audioOutputDescription() -> [String: Any] {
var result: [String: Any] = ["read_only": true, "audio_stream_opened": false,
    "aec_capability": "not_inferred", "per_app_output": "not_observed"]
if let output = outputNumber(AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyDefaultOutputDevice),
   output != kAudioObjectUnknown {
    let transport = outputNumber(output, kAudioDevicePropertyTransportType)
    let source = outputNumber(output, kAudioDevicePropertyDataSource, scope: kAudioDevicePropertyScopeOutput)
    result["status"] = "ok"
    result["device_id"] = Int(output)
    result["name"] = outputName(output) ?? "unknown"
    result["transport"] = transport.map(outputFourCC) ?? "unknown"
    result["data_source"] = source.map(outputFourCC) ?? "unknown"
    result["output_kind"] = transport == kAudioDeviceTransportTypeBuiltIn ? "built_in_route_to_confirm" : "external_route_to_confirm"
} else {
    result["status"] = "unavailable"
}

return result
}

@main struct OutputInfo {static func main() throws {let data=try JSONSerialization.data(withJSONObject:audioOutputDescription(),options:[.sortedKeys]);print(String(decoding:data,as:UTF8.self))}}
