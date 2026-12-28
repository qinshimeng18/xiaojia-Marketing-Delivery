import contextlib
import io
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import video


class VideoApprovalTests(unittest.TestCase):
    def run_approve(self, response=None, error=None):
        output = io.StringIO()
        args = ['video.py', 'approve', '--conversation-id', 'c1', '--action-id', 'a1', '--revision', '2', '--confirm']
        with patch('sys.argv', args), patch('video.get_api_key', return_value='test'), patch('video.open_json', return_value=response, side_effect=error) as call, contextlib.redirect_stdout(output):
            code = video.main()
        self.assertEqual(call.call_count, 1)
        return code, json.loads(output.getvalue())

    def test_timeout_means_unknown_not_failed(self):
        code, result = self.run_approve(error=TimeoutError())
        self.assertEqual(code, 2)
        self.assertEqual(result['submission_status'], 'unknown')
        self.assertEqual(result['conversation_id'], 'c1')

    def test_accepted_keeps_job(self):
        code, result = self.run_approve(response={'status': 'accepted', 'job_id': 'j1'})
        self.assertEqual(code, 0)
        self.assertEqual(result['job_id'], 'j1')

    def test_http_rejection_not_hidden(self):
        with self.assertRaises(HTTPError):
            self.run_approve(error=HTTPError('https://example.org', 403, 'forbidden', {}, None))


class PlanTests(unittest.TestCase):
    def test_model(self):
        with patch('sys.argv', ['video.py', 'plan', '--message', '实拍', '--video-model', 'm1']), \
                patch('video.get_api_key', return_value='test'), patch('urllib.request.urlopen', return_value=io.BytesIO(b'event: meta\ndata: {"conversation_id":"c"}\n\n')) as call, \
                contextlib.redirect_stdout(io.StringIO()):
            video.main()
            self.assertTrue(call.call_args.args[0].full_url.endswith('/chat_stream'))
            self.assertEqual(json.loads(call.call_args.args[0].data)['video_model'], 'm1')

    def test_engines_and_query(self):
        for args in [['plan', '--message', '教程', '--engine', 'code'], ['plan', '--message', '教程'],
                     ['result', '--conversation-id', 'c', '--action-id', 'a']]:
            with patch('sys.argv', ['video.py', *args]), patch('video.get_api_key', return_value='test'), \
                    patch('video.open_json' if args[0] == 'result' else '_openapi_common.open_json', return_value={}) as call, contextlib.redirect_stdout(io.StringIO()):
                video.main()
                body = json.loads(call.call_args.args[0].data)
                if args[0] == 'result':
                    self.assertEqual(body, {'conversation_id': 'c', 'action_id': 'a'})
                else:
                    self.assertTrue(body['allow_code_video'])
                    self.assertEqual(body['message'].startswith('用代码制作：'), 'code' in args)

    def test_conflicting_model(self):
        with patch('sys.argv', ['video.py', 'plan', '--engine', 'auto', '--video-model', 'm', '--message', '教程']), \
                patch('video.get_api_key') as key, contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            video.main()
        key.assert_not_called()

    def test_executing(self):
        with patch('sys.argv', ['video.py', 'result', '--conversation-id', 'c']), patch('video.get_api_key', return_value='test'), \
                patch('video.open_json', return_value={'generation_status': 'executing'}), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(video.main(), 2)

    def test_export(self):
        import export_ppt
        with patch('sys.argv', ['export_ppt.py', '--conversation-id', 'c', '--job-id', ' j ']), \
                patch('export_ppt.get_api_key', return_value='test'), contextlib.redirect_stdout(io.StringIO()), \
                patch('export_ppt.open_json', return_value={'status': 'ok', 'pptx_url': 'https://example.org/a.pptx'}) as call:
            self.assertEqual(export_ppt.main(), 0)
            request = call.call_args.args[0]
            self.assertTrue(request.full_url.endswith('/openapi/ppt/export'))
            self.assertEqual(json.loads(request.data), {'conversation_id': 'c', 'job_id': 'j'})

    def test_models(self):
        import list_models
        with patch('sys.argv', ['list_models.py']), patch('list_models.get_api_key', return_value='test'), \
                patch('list_models.open_json', return_value={'models': {'video': []}}) as send, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(list_models.main(), 0)
            request = send.call_args.args[0]
            self.assertEqual(request.get_method(), 'GET')
            self.assertTrue(request.full_url.endswith('/openapi/models'))
            self.assertIsNone(request.data)

    def test_approval_disconnect(self):
        from http.client import IncompleteRead
        from urllib.error import URLError
        from unittest.mock import MagicMock
        truncated = MagicMock()
        truncated.__enter__.return_value.read.return_value = b'{"status":'
        for error in [URLError('断线'), IncompleteRead(b''), None,
                      *[HTTPError('https://example.org', code, '网关故障', {}, None) for code in (502, 503, 504)]]:
            output = io.StringIO()
            with self.subTest(error=error), patch('sys.argv', ['video.py', 'approve', '--conversation-id', 'c',
                    '--action-id', 'a', '--revision', '1', '--confirm']), patch('video.get_api_key', return_value='test'), \
                    patch('urllib.request.urlopen', side_effect=error, return_value=truncated) as send, contextlib.redirect_stdout(output):
                self.assertEqual(video.main(), 2)
                send.assert_called_once()
                result = json.loads(output.getvalue())
                self.assertEqual(result['submission_status'], 'unknown')
                self.assertIn('conversation_id=c', result['web_url'])
