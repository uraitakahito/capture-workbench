$version: "2"

namespace dev.captureworkbench

use aws.protocols#restJson1

/// ブラウザから capture-workbench に送る HTTP リクエスト。既定の接続先は http://127.0.0.1:7080 です。
/// Host は起動したポートの 127.0.0.1 または localhost に限ります。
@title("capture-workbench")
@restJson1
service CaptureWorkbench {
    version: "1"
    operations: [
        GetWorkbenchHealth
        Login
        LoginCallback
        Logout
        ValidateWacz
        ListWaczLines
        GetWaczLine
        ListWaczRecords
        GetWaczRecord
        GetWaczRecordBody
    ]
}
