$version: "2"

namespace dev.captureworkbench

/// Host が workbench のものと一致しません。
@error("client")
@httpError(403)
structure InvalidHost {
    @required
    error: String
}

/// code または state が無効です。
@error("client")
@httpError(400)
structure InvalidCallback {
    @httpPayload
    text: String
}

/// サインイン先の設定がありません。
@error("server")
@httpError(503)
structure IdentityUnavailable {
    @httpPayload
    text: String
}

/// IdP、capture-ledger、検証サービスなどへの接続に失敗しました。
@error("server")
@httpError(502)
structure UpstreamFailure {
    @required
    error: String

    params: Document
}

/// セッションが無いか、更新できませんでした。login に移動してください。
@error("client")
@httpError(401)
structure NotSignedIn {
    @required
    error: String

    @required
    login: String

    params: Document
}

/// 引数を確認してください。検証サービスからのエラーは code と message を返します。
@error("client")
@httpError(400)
structure InvalidWaczRequest {
    error: String
    params: Document
    code: String
    message: String
}

/// 対象が存在しないか、閲覧が許可されていません。
@error("client")
@httpError(404)
structure ArchiveNotFound {
    @required
    error: String
}

/// 画像以外のデータや SVG は表示できません。
@error("client")
@httpError(415)
structure NotRaster {
    @required
    code: String

    @required
    message: String
}
