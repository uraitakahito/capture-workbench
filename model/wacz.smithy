$version: "2"

namespace dev.captureworkbench

enum Locale {
    JA = "ja"
    EN = "en"
}

enum ValidationProfile {
    SPEC = "spec"
    BROWSERHIVE = "browserhive"
}

structure ValidationSummary {
    @required
    passed: Long

    @required
    failed: Long

    @required
    warnings: Long

    @required
    info: Long

    @required
    durationMs: Double
}

list Details {
    member: Document
}

structure WireLine {
    @required
    n: Long

    @required
    text: String

    @required
    cut: Boolean

    @required
    binary: Boolean

    @required
    bytes: Long
}

list Lines {
    member: WireLine
}

structure Field {
    @required
    label: String

    @required
    value: String

    @required
    fromJson: Boolean
}

list Fields {
    member: Field
}

structure RecordSummary {
    @required
    offset: Long

    @required
    length: Long

    @required
    type: String

    @required
    indexed: Boolean

    uri: String

    date: String

    contentType: String

    status: Integer

    mime: String
}

list Records {
    member: RecordSummary
}

structure Header {
    @required
    name: String

    @required
    value: String
}

list Headers {
    member: Header
}

structure HttpBlock {
    @required
    status: String

    @required
    headers: Headers
}

enum BodyKind {
    TEXT = "text"
    IMAGE = "image"
    BINARY = "binary"
}

structure RecordBody {
    @required
    kind: BodyKind

    content: String

    truncated: Boolean

    mime: String

    byteLength: Long
}

/// WACZ を検証します。本文は不要です。locale の既定は ja、profile の既定は spec です。
@tags(["WACZ"])
@http(method: "POST", uri: "/wacz/{id}/validate", code: 200)
operation ValidateWacz {
    input := {
        @required
        @httpLabel
        id: String

        @httpQuery("locale")
        locale: Locale

        @httpQuery("profile")
        profile: ValidationProfile
    }

    output := {
        @required
        validatorVersion: String

        @required
        profile: Document

        @required
        source: Document

        @required
        summary: ValidationSummary

        @required
        issues: Details

        @required
        entries: Details

        @required
        rules: Details

        stats: Document

        skipped: Details

        warcinfo: Details
    }

    errors: [
        InvalidHost
        InvalidWaczRequest
        NotSignedIn
        ArchiveNotFound
        UpstreamFailure
    ]
}

/// ファイルの行を 0 始まりで最大 500 行取得します。末尾では next が null になります。
@tags(["WACZ"])
@readonly
@http(method: "GET", uri: "/wacz/{id}/lines", code: 200)
operation ListWaczLines {
    input := {
        @required
        @httpLabel
        id: String

        @required
        @httpQuery("path")
        path: String

        @required
        @range(min: 0)
        @httpQuery("from")
        from: Long

        @required
        @range(min: 1)
        @httpQuery("count")
        count: Long
    }

    output := {
        @required
        lines: Lines

        @required
        @nullable
        next: Long

        @required
        gunzipped: Boolean
    }

    errors: [
        InvalidHost
        InvalidWaczRequest
        NotSignedIn
        ArchiveNotFound
        UpstreamFailure
    ]
}

/// 0 始まりの行番号で 1 行を取得します。切り詰めた行とバイナリの fields は空です。
@tags(["WACZ"])
@readonly
@http(method: "GET", uri: "/wacz/{id}/line", code: 200)
operation GetWaczLine {
    input := {
        @required
        @httpLabel
        id: String

        @required
        @httpQuery("path")
        path: String

        @required
        @range(min: 0)
        @httpQuery("n")
        n: Long
    }

    output := {
        @required
        n: Long

        @required
        text: String

        @required
        cut: Boolean

        @required
        binary: Boolean

        @required
        bytes: Long

        @required
        fields: Fields

        @required
        gunzipped: Boolean
    }

    errors: [
        InvalidHost
        InvalidWaczRequest
        NotSignedIn
        ArchiveNotFound
        UpstreamFailure
    ]
}

/// WARC レコードを 0 始まりで最大 1000 件取得します。末尾では next が null になります。
@tags(["WACZ"])
@readonly
@http(method: "GET", uri: "/wacz/{id}/records", code: 200)
operation ListWaczRecords {
    input := {
        @required
        @httpLabel
        id: String

        @required
        @httpQuery("path")
        path: String

        @required
        @range(min: 0)
        @httpQuery("from")
        from: Long

        @required
        @range(min: 1)
        @httpQuery("count")
        count: Long
    }

    output := {
        @required
        records: Records

        @required
        @nullable
        next: Long

        @required
        total: Long
    }

    errors: [
        InvalidHost
        InvalidWaczRequest
        NotSignedIn
        ArchiveNotFound
        UpstreamFailure
    ]
}

/// 一覧の offset と length でレコードを指定し、見出しと本文の情報を取得します。
@tags(["WACZ"])
@readonly
@http(method: "GET", uri: "/wacz/{id}/record", code: 200)
operation GetWaczRecord {
    input := {
        @required
        @httpLabel
        id: String

        @required
        @httpQuery("path")
        path: String

        @required
        @range(min: 0)
        @httpQuery("offset")
        offset: Long

        @required
        @range(min: 1)
        @httpQuery("length")
        length: Long
    }

    output := {
        @required
        warc: Headers

        http: HttpBlock

        @required
        body: RecordBody
    }

    errors: [
        InvalidHost
        InvalidWaczRequest
        NotSignedIn
        ArchiveNotFound
        UpstreamFailure
    ]
}

/// レコードの画像をバイト列で取得します。応答は nosniff、sandbox、no-store 付きです。
@tags(["WACZ"])
@readonly
@http(method: "GET", uri: "/wacz/{id}/record/body", code: 200)
operation GetWaczRecordBody {
    input := {
        @required
        @httpLabel
        id: String

        @required
        @httpQuery("path")
        path: String

        @required
        @range(min: 0)
        @httpQuery("offset")
        offset: Long

        @required
        @range(min: 1)
        @httpQuery("length")
        length: Long
    }

    output := {
        @required
        @httpPayload
        image: Blob
    }

    errors: [
        InvalidHost
        InvalidWaczRequest
        NotSignedIn
        ArchiveNotFound
        UpstreamFailure
        NotRaster
    ]
}
