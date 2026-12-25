import contextlib
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import _common
import chat
import chat_result
import video


class Audit(unittest.TestCase):
    def test_error(self):
        with patch('_common.get_chat_result', side_effect=[{'status':'error','code':'invalid_api_key','message':'失效'}]) as send, patch('_common.time.sleep'):
            result = _common.poll_chat_result('c')
            send.assert_called_once()
            self.assertIn('登录', result['message'])

    def test_video(self):
        output = io.StringIO()
        with patch('sys.argv', ['video', 'plan', '--message', '宣传']), patch('video.get_api_key', return_value='test'), \
                patch('video.open_json', return_value={'status':'accepted','conversation_id':'c'}) as send, \
                patch('_common.get_chat_result', return_value={'status':'completed','content_type':'agent_pending_action'}), \
                patch('_common.get_api_key', return_value='test'), patch('_common.open_json', return_value={'status':'ok','action':{'revision':2}}), contextlib.redirect_stdout(output):
            video.main()
            self.assertTrue(send.call_args.args[0].full_url.endswith('/chat_submit'))
            self.assertEqual(json.loads(output.getvalue())['status'], 'input_required')

    def test_pending(self):
        output = io.StringIO()
        with patch('sys.argv',['chat_result','--conversation-id','c']), patch('_common.get_chat_result', return_value={'status':'completed','content_type':'agent_pending_action','result':{'private':1}}), patch('_common.get_api_key', return_value='test'), patch('_common.open_json', return_value={'status':'ok','action':{'revision':2}}), contextlib.redirect_stdout(output):
            chat_result.main()
            self.assertEqual(json.loads(output.getvalue())['status'], 'input_required')
            self.assertNotIn('private',output.getvalue())

    def test_timeout(self):
        with patch('sys.argv',['chat_result','--conversation-id','c','--timeout','0']), patch('_common.get_chat_result', return_value={'status':'running'}), contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(chat_result.main(), 2)
            self.assertIn('仍在生成', output.getvalue())
            self.assertIn('chat_result.py --conversation-id c',output.getvalue())

    def test_shared(self):
        with TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True):
            home = Path(tmp)
            path = _common.persist_local_config('test', home=home)
            self.assertEqual(path,home/'.xiaojia/config.json')
            self.assertEqual(path.stat().st_mode & 0o777,0o600)
            self.assertEqual(_common.get_api_key(home=home,auto_login=False),'test')

    def test_image(self):
        with patch('sys.argv',['chat','--message','笔记','--image-file','a.png','--billing-mode','team','--team-id','7']), patch('_common.openapi_upload_image',return_value={'status':'ok','upload_id':'img'}), patch('_common.get_api_key',return_value='test'),patch('_common.open_json',return_value={'status':'accepted'}) as send, contextlib.redirect_stdout(io.StringIO()):
            chat.main()
            payload=json.loads(send.call_args.args[0].data)
            self.assertEqual(payload['reference_image_upload_ids'],['img'])
            self.assertEqual(payload['team_id'],'7')

    def test_login(self):
        import login
        with TemporaryDirectory() as tmp, patch.dict(os.environ, {'HOME':tmp}, clear=True), patch('login.start_login',return_value={'login_token':'test'}), patch('login.get_login_result',return_value={'status':'success','api_key':'secret'}),contextlib.redirect_stdout(io.StringIO()) as output:
            for mode in ('start','status'):
                with patch('sys.argv',['login',mode]):
                    login.main()
            self.assertIn('login_token=test',output.getvalue())
            self.assertNotIn('secret',output.getvalue())
            self.assertFalse((Path(tmp)/'.zshrc').exists())
            self.assertEqual(_common.get_api_key(auto_login=False),'secret')

    def test_host_contracts(self):
        root = Path(__file__).resolve().parents[1]
        skill = (root/'SKILL.md').read_text()
        self.assertNotIn('env:',skill.split('requires:')[1].split('primaryEnv:')[0])
        for text in [skill,(root/'skills/xiaojia-marketing-delivery/SKILL.md').read_text()]:
            for term in ['定时任务','频率和费用','agent_pending_action','附件','团队积分','规划本身','主题、受众','禁止重发','报价缺失','网页']:
                self.assertIn(term,text)
        prompt = (root/'agents/openai.yaml').read_text()
        self.assertLess(len(prompt),500)
        self.assertNotIn('--video-model',prompt)

    def test_read_timeout(self):
        with patch('_common.get_chat_result',side_effect=TimeoutError()):
            result = _common.poll_chat_result('c')
            self.assertEqual(result['conversation_id'],'c')
            self.assertEqual(result['status'],'running')
