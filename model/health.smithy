$version: "2"

namespace dev.captureworkbench

/// サーバーの稼働状況と、画面で使う接続先を返します。サインインは不要です。
@readonly
@tags(["稼働状況"])
@http(method: "GET", uri: "/healthz", code: 200)
operation GetWorkbenchHealth {
    output := {
        @required
        ok: Boolean

        /// サインインしていなければ null。表示専用の情報です。
        @required
        @nullable
        signedIn: SignedInUser

        @required
        replaywebPlayerOrigin: String

        @required
        capturePlayerOrigin: String

        @required
        windmillOrigin: String

        @required
        windmillWorkspace: String

        @required
        authzdeskOrigin: String

        /// capture-ledger へ中継する POST の本文上限（バイト）。
        @required
        writeLimit: Long
    }

    errors: [
        InvalidHost
    ]
}

structure SignedInUser {
    @required
    user: String

    @required
    groups: Strings
}
