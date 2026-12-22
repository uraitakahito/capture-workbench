$version: "2"

namespace dev.captureworkbench

/// Host が workbench のものと一致しません。
@error("client")
@httpError(403)
structure InvalidHost {
    @required
    error: String
}
