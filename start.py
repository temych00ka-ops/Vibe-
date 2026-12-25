"""Start the static app on loopback with Python 3.9+ (standard library only)."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

ROOT = Path(__file__).resolve().parent
FILES = {"index.html", "styles.css", "system.md", "robot.svg", "logo.svg"}
FILES.update("js/" + path.name for path in (ROOT / "js").glob("*.js"))


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_head(self):
        path = self.path.split("?", 1)[0]
        if path != "/" and path[1:] not in FILES:
            self.send_error(404)
            return
        return super().send_head()

    def guess_type(self, path):
        if path.endswith(".js"):
            return "text/javascript"
        return super().guess_type(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"Vibe: {url}\nStop: Ctrl+C", flush=True)
        try:
            webbrowser.open(url)
            server.serve_forever()
        except KeyboardInterrupt:
            pass
