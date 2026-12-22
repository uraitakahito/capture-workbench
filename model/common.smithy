$version: "2"

namespace dev.captureworkbench

/// 応答に明示的な null を許す項目。
@trait(selector: "structure > member")
structure nullable {}

list Strings {
    member: String
}
