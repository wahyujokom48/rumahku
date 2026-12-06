import http.server
import json
import mimetypes
import os
import re
import socketserver
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
TOKEN_RE = re.compile(r'^\d+:[A-Za-z0-9_-]{20,}$')
FILE_ID_RE = re.compile(r'^[A-Za-z0-9_-]{10,}$')


class RumahkuHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != '/api/telegram-file':
            self.send_error(404, 'Not found')
            return

        try:
            length = int(self.headers.get('Content-Length', '0'))
            body = self.rfile.read(min(length, 8192))
            payload = json.loads(body.decode('utf-8'))
            bot_token = str(payload.get('botToken', '')).strip()
            file_id = str(payload.get('fileId', '')).strip()

            if not TOKEN_RE.match(bot_token) or not FILE_ID_RE.match(file_id):
                self._send_json(400, {'ok': False, 'error': 'Token atau fileId Telegram tidak valid.'})
                return

            meta_url = f'https://api.telegram.org/bot{bot_token}/getFile?file_id={urllib.parse.quote(file_id)}'
            with urllib.request.urlopen(meta_url, timeout=15) as meta_res:
                meta_json = json.loads(meta_res.read().decode('utf-8'))

            if not meta_json.get('ok') or not meta_json.get('result', {}).get('file_path'):
                self._send_json(400, {'ok': False, 'error': 'Gagal mendapatkan lokasi file dari Telegram.'})
                return

            file_path = meta_json['result']['file_path'].lstrip('/')
            if '..' in file_path:
                self._send_json(400, {'ok': False, 'error': 'Path file tidak valid.'})
                return

            download_url = f'https://api.telegram.org/file/bot{bot_token}/{file_path}'
            with urllib.request.urlopen(download_url, timeout=30) as file_res:
                data = file_res.read()
                content_type = (
                    file_res.headers.get('Content-Type')
                    or mimetypes.guess_type(file_path)[0]
                    or 'application/octet-stream'
                )

            filename = os.path.basename(file_path) or 'telegram-file'
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('X-Telegram-Filename', filename)
            self.end_headers()
            self.wfile.write(data)
        except urllib.error.HTTPError as err:
            self._send_json(err.code, {'ok': False, 'error': f'HTTP {err.code} dari Telegram'})
        except Exception as exc:
            self._send_json(500, {'ok': False, 'error': str(exc)})

    def _send_json(self, code, obj):
        raw = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    server = ThreadingHTTPServer(('127.0.0.1', port), RumahkuHandler)
    print(f'RUMAHKU server berjalan di http://127.0.0.1:{port}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
