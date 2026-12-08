"""Legacy Flask Chat compatibility; AST isolation, fake credentials, no network."""
import ast
import copy
import io
import json
import os
from pathlib import Path
import tempfile
import types
import unittest
import urllib.error
from unittest.mock import patch
from flask import Flask, jsonify, request

ROOT = Path(__file__).resolve().parents[1]


def isolated_chat(config):
    module = types.ModuleType('isolated_chat')
    module.__dict__.update(app=Flask('chat-tests'), jsonify=jsonify, request=request,
        json=json, os=os, urllib=urllib, GEMINI_TIMEOUT_SECS=1)
    selected = {'api_chat_post', '_call_openrouter_chat', '_get_gemini_keys',
                '_coerce_messages_for_gemini', '_load_ai_config', '_save_ai_config'}
    tree = ast.parse((ROOT / 'server.py').read_text(encoding='utf-8-sig'))
    exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef)
                                 and n.name in selected], type_ignores=[]), 'server.py', 'exec'), module.__dict__)
    module.real_load = module._load_ai_config
    module._load_ai_config = lambda: copy.deepcopy(config)
    module._build_system_prompt = lambda domain: 'SYNTHETIC SYSTEM'
    module._http_post = lambda *args, **kwargs: (_ for _ in ()).throw(AssertionError('Unexpected network call'))
    return module


class LegacyChatProviderTests(unittest.TestCase):
    def config(self, provider):
        return {'provider': provider,
                'gemini': {'api_keys': ['FAKE_GEMINI'], 'model': 'saved-gemini'},
                'openrouter': {'api_key': 'FAKE_ROUTER', 'model': 'saved-router'},
                'openai': {'api_key': 'FAKE_OPENAI', 'model': 'saved-openai'}}

    def send(self, module):
        return module.app.test_client().post('/api/chat', json={
            'provider': 'gemini', 'messages': [{'role': 'user', 'content': 'SYNTHETIC USER'}]})

    def test_selected_openai_router_and_alias_keep_model_and_ignore_stale_request(self):
        for selected in ('openai', 'gpt', 'openrouter'):
            with self.subTest(provider=selected):
                module = isolated_chat(self.config(selected))
                calls = []
                def post(url, **kwargs):
                    calls.append((url, kwargs))
                    return 200, json.dumps({'choices': [{'message': {'content': 'OK'}, 'finish_reason': 'stop'}]})
                module._http_post = post
                response = self.send(module)
                actual = 'openrouter' if selected == 'openrouter' else 'openai'
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json['_provider'], actual)
                self.assertEqual(len(calls), 1)
                self.assertEqual(calls[0][1]['json_body']['model'], self.config(selected)[actual]['model'])
                self.assertIn('api.openai.com' if actual == 'openai' else 'openrouter.ai', calls[0][0])

    def test_missing_selected_key_never_uses_another_configured_provider(self):
        for provider in ('openai', 'openrouter', 'gemini'):
            config = self.config(provider)
            config[provider] = {'api_key': '', 'api_keys': []}
            self.assertEqual(self.send(isolated_chat(config)).status_code, 400)

    def test_gemini_rotates_keys_only_and_keeps_saved_model(self):
        config = self.config('gemini')
        config['gemini']['api_keys'].append('FAKE_GEMINI_2')
        module = isolated_chat(config)
        calls = []
        def post(url, **kwargs):
            calls.append(url)
            if len(calls) == 1:
                raise urllib.error.HTTPError(url, 429, 'rate', {}, io.BytesIO(b'{"error":{"code":429}}'))
            return 200, json.dumps({'candidates': [{'content': {'parts': [{'text': 'OK'}]}}]})
        module._http_post = post
        response = self.send(module)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json['_key_index'], 2)
        self.assertTrue(all('models/saved-gemini:' in url for url in calls))

    def test_exhausted_or_failed_provider_never_falls_back_or_exposes_raw_error(self):
        for provider in ('gemini', 'openrouter', 'openai'):
            with self.subTest(provider=provider):
                module = isolated_chat(self.config(provider))
                calls = []
                def post(url, **kwargs):
                    calls.append(url)
                    raise RuntimeError('FAKE_SECRET_KEY and SYNTHETIC USER https://private.invalid')
                module._http_post = post
                response = self.send(module)
                self.assertEqual(response.status_code, 502)
                self.assertEqual(len(calls), 1)
                self.assertNotIn('FAKE_SECRET_KEY', response.get_data(as_text=True))
                self.assertNotIn('private.invalid', response.get_data(as_text=True))
                self.assertNotIn('SYNTHETIC USER', response.get_data(as_text=True))

    def test_openai_truncated_or_empty_response_fails_closed(self):
        for choice in ({'message': {'content': 'partial'}, 'finish_reason': 'length'},
                       {'message': {'content': ''}, 'finish_reason': 'stop'}):
            module = isolated_chat(self.config('openai'))
            module._http_post = lambda *a, **kw: (200, json.dumps({'choices': [choice]}))
            self.assertEqual(self.send(module).status_code, 502)

    def test_unknown_provider_fails_without_echoing_input(self):
        response = self.send(isolated_chat(self.config('FAKE_SECRET_PROVIDER')))
        self.assertEqual(response.status_code, 400)
        self.assertNotIn('FAKE_SECRET_PROVIDER', response.get_data(as_text=True))

    def test_legacy_config_roundtrip_preserves_openai_and_explicit_key_clearing(self):
        module = isolated_chat({})
        with tempfile.TemporaryDirectory(prefix='cnc-chat-fixture-') as directory, patch.dict(os.environ, {}, clear=True):
            module.AI_CONFIG_PATH = str(Path(directory) / 'config.json')
            module.AI_CONFIG_PATH_LEGACY = str(Path(directory) / 'legacy.json')
            config = self.config('openai')
            config['gemini'] = {'api_key': '', 'api_keys': [], 'model': 'saved-gemini'}
            module._save_ai_config(config)
            os.environ['GOOGLE_API_KEY'] = 'FAKE_ENV_MUST_NOT_RETURN'
            restored = module.real_load()
            self.assertEqual(restored['openai'], config['openai'])
            self.assertEqual(restored['gemini']['api_key'], '')
            self.assertEqual(module._get_gemini_keys(restored), [])


if __name__ == '__main__':
    unittest.main()
