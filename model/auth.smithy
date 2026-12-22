$version: "2"

namespace dev.captureworkbench

/// IdP のサインイン画面へ移動します。state と PKCE の verifier をサーバーに保存します。
// IdP との往復で状態を変更し、成功時はブラウザを別の URL に移動する。
@suppress(["HttpMethodSemantics.MissingReadonlyTrait", "HttpResponseCodeSemantics"])
@tags(["サインイン"])
@http(method: "GET", uri: "/login", code: 302)
operation Login {
    input := {
        /// 戻り先の画面のパス。対象外のパスや 2000 字を超える値は / に戻ります。
        @httpQuery("back")
        back: String
    }

    output := {
        @required
        @httpHeader("Location")
        location: String
    }

    errors: [
        InvalidHost
        IdentityUnavailable
        UpstreamFailure
    ]
}

/// IdP から戻ったコードを交換し、セッションを設定して元の画面に戻ります。
// IdP との往復で状態を変更し、成功時はブラウザを別の URL に移動する。
@suppress(["HttpMethodSemantics.MissingReadonlyTrait", "HttpResponseCodeSemantics"])
@tags(["サインイン"])
@http(method: "GET", uri: "/callback", code: 302)
operation LoginCallback {
    input := {
        @required
        @httpQuery("code")
        code: String

        @required
        @httpQuery("state")
        state: String
    }

    output: SessionRedirect

    errors: [
        InvalidHost
        InvalidCallback
        UpstreamFailure
    ]
}

/// セッションと Cookie を削除し、IdP のサインアウト先へ移動します。取得できない場合は / に戻ります。
// IdP との往復で状態を変更し、成功時はブラウザを別の URL に移動する。
@suppress(["HttpMethodSemantics.MissingReadonlyTrait", "HttpResponseCodeSemantics"])
@tags(["サインイン"])
@http(method: "GET", uri: "/logout", code: 302)
operation Logout {
    output: SessionRedirect
    errors: [
        InvalidHost
    ]
}

structure SessionRedirect {
    @required
    @httpHeader("Location")
    location: String

    /// workbench_session を設定します。サインアウト時は Max-Age=0 で削除します。
    @required
    @httpHeader("Set-Cookie")
    cookie: String
}
