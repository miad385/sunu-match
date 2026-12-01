"""Mini-serveur HTTP local (CORS + Private Network Access) pour injecter les
fixtures vidéo dans la page de prévisualisation pendant les tests E2E.
Usage test uniquement, jamais en production."""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class CorsHandler(SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        """Prévol CORS / Private Network Access exigé par Chrome depuis une
        page HTTPS publique vers 127.0.0.1."""
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def log_message(self, *args: object) -> None:
        pass


if __name__ == "__main__":
    import os

    os.chdir(r"C:\dev\sunu-match\worker\tests\fixtures")
    ThreadingHTTPServer(("127.0.0.1", 8765), CorsHandler).serve_forever()
