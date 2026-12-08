"""Exercise local API guards without loading settings, starting services or opening files."""

import ast
from pathlib import Path
import types
import unittest
from unittest.mock import Mock
from urllib.parse import urlsplit

from flask import Flask, Response, jsonify, request


ROOT = Path(__file__).resolve().parents[1]
FUNCTIONS = {
    '_trusted_desktop_origins', '_is_trusted_desktop_request',
    '_require_local_api_request', 'add_cors_headers', 'api_open_file',
}


class LocalApiSecurityTests(unittest.TestCase):
    def setUp(self):
        self.opener = Mock()
        self.environment = {}
        fake_os = types.SimpleNamespace(
            name='nt', environ=self.environment, startfile=self.opener,
            path=types.SimpleNamespace(exists=lambda _path: True),
        )
        self.app = Flask(__name__)
        nodes = []
        for node in ast.parse((ROOT / 'server.py').read_text(encoding='utf-8-sig')).body:
            if isinstance(node, ast.FunctionDef) and node.name in FUNCTIONS:
                node.decorator_list = []
                nodes.append(node)
        self.namespace = {
            'app': self.app, 'request': request, 'Response': Response, 'jsonify': jsonify,
            'os': fake_os, 'sys': types.SimpleNamespace(frozen=True), 'urlsplit': urlsplit,
        }
        exec(compile(ast.Module(body=nodes, type_ignores=[]), 'server.py', 'exec'), self.namespace)
        self.app.before_request(self.namespace['_require_local_api_request'])
        self.app.after_request(self.namespace['add_cors_headers'])
        self.app.add_url_rule('/api/open-file', view_func=self.namespace['api_open_file'], methods=['POST', 'OPTIONS'])
        self.client = self.app.test_client()

    def post(self, headers=None, remote='127.0.0.1', host='localhost:5001'):
        return self.client.post('/api/open-file', base_url=f'http://{host}',
                                json={'filePath': 'C:/quotes/quote.xlsx'}, headers=headers or {},
                                environ_overrides={'REMOTE_ADDR': remote})

    def test_trusted_desktop_origins_and_native_proxy_are_allowed(self):
        for origin in (None, 'http://localhost:5000', 'http://127.0.0.1:5000', 'http://localhost:5001', 'http://[::1]:5000'):
            with self.subTest(origin=origin):
                response = self.post({'Origin': origin} if origin else {})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers.get('Access-Control-Allow-Origin'), origin)
        self.assertEqual(self.opener.call_count, 5)

    def test_foreign_opaque_and_malformed_origins_cannot_open_files(self):
        for origin in ('https://audit.invalid', 'null', 'http://localhost:5000.audit.invalid', 'http://localhost:5000@audit.invalid', ''):
            with self.subTest(origin=origin):
                response = self.post({'Origin': origin})
                self.assertEqual(response.status_code, 403)
                self.assertNotIn('Access-Control-Allow-Origin', response.headers)
        self.opener.assert_not_called()

    def test_remote_peer_and_rebinding_host_are_rejected(self):
        self.assertEqual(self.post(remote='192.0.2.10').status_code, 403)
        self.assertEqual(self.post(host='audit.invalid:5001').status_code, 403)
        self.opener.assert_not_called()

    def test_browser_without_origin_cannot_bypass_guard(self):
        self.assertEqual(self.post({'Sec-Fetch-Site': 'cross-site'}).status_code, 403)
        self.assertEqual(self.post({'Referer': 'https://audit.invalid/page'}).status_code, 403)
        self.opener.assert_not_called()

    def test_forwarded_remote_requests_do_not_become_local(self):
        for header in ('Forwarded', 'X-Forwarded-For', 'X-Forwarded-Host', 'X-Forwarded-Proto', 'X-Real-IP'):
            with self.subTest(header=header):
                response = self.post({header: '192.0.2.10'})
                self.assertEqual(response.status_code, 403)
        self.opener.assert_not_called()

    def test_configured_local_port_is_supported(self):
        self.environment['PORT'] = '5700'
        self.assertEqual(self.post({'Origin': 'http://localhost:5700'}).status_code, 200)
        self.opener.assert_called_once()

    def test_preflight_is_inert_and_has_no_wildcard(self):
        response = self.client.options('/api/open-file', base_url='http://localhost:5001',
                                       headers={'Origin': 'http://localhost:5000'})
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.headers['Access-Control-Allow-Origin'], 'http://localhost:5000')
        self.assertIn('Origin', response.headers['Vary'])
        self.opener.assert_not_called()


if __name__ == '__main__':
    unittest.main()
