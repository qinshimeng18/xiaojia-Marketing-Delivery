import contextlib
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import _openapi_common
import chat
import chat_result
import video


class Audit(unittest.TestCase):
    def test_error(self):
        with patch('_openapi_common.get_chat_result', side_effect=[{'status':'error','code':'invalid_api_key','message':'失效'}]) as send, patch('_openapi_common.time.sleep'):
            result = _openapi_common.poll_chat_result('c')
            send.assert_called_once()
            self.assertIn('登录', result['message'])

    def test_video(self):
        output = io.StringIO()
        with patch('sys.argv', ['video', 'plan', '--message', '宣传']), patch('video.get_api_key', return_value='test'), \
                patch('_openapi_common.open_json', side_effect=[{'status':'accepted','conversation_id':'c'}, {'status':'ok','action':{'revision':2}}]) as send, \
                patch('_openapi_common.get_chat_result', return_value={'status':'completed','content_type':'agent_pending_action'}), \
                patch('_openapi_common.get_api_key', return_value='test'), contextlib.redirect_stdout(output):
            video.main()
            self.assertTrue(send.call_args_list[0].args[0].full_url.endswith('/chat_submit'))
            self.assertEqual(json.loads(output.getvalue())['status'], 'input_required')

    def test_pending(self):
        output = io.StringIO()
        with patch('sys.argv',['chat_result','--conversation-id','c']), patch('_openapi_common.get_chat_result', return_value={'status':'completed','content_type':'agent_pending_action','result':{'private':1}}), patch('_openapi_common.get_api_key', return_value='test'), patch('_openapi_common.open_json', return_value={'status':'ok','action':{'revision':2}}), contextlib.redirect_stdout(output):
            chat_result.main()
            self.assertEqual(json.loads(output.getvalue())['status'], 'input_required')
            self.assertNotIn('private',output.getvalue())

    def test_timeout(self):
        with patch('sys.argv',['chat_result','--conversation-id','c','--timeout','0']), patch('_openapi_common.get_chat_result', return_value={'status':'running'}), contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(chat_result.main(), 2)
            self.assertIn('仍在生成', output.getvalue())
            self.assertIn('chat_result.py --conversation-id c',output.getvalue())

    def test_shared(self):
        with TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True):
            home = Path(tmp)
            path = _openapi_common.persist_local_config('test', home=home)
            self.assertEqual(path,home/'.workbuddy/skills/xiaojia-openapi-chat.json')
            self.assertEqual(path.stat().st_mode & 0o777,0o600)
            self.assertEqual(path.parent.stat().st_mode & 0o777,0o700)
            self.assertEqual(_openapi_common.get_api_key(home=home,auto_login=False),'test')

    def test_image(self):
        with patch('sys.argv',['chat','--message','笔记','--image-file','a.png','--billing-mode','team','--team-id','7']), patch('_openapi_common.openapi_upload_image',return_value={'status':'ok','upload_id':'img'}), patch('_openapi_common.get_api_key',return_value='test'),patch('_openapi_common.open_json',return_value={'status':'accepted'}) as send, contextlib.redirect_stdout(io.StringIO()):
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
            self.assertEqual(_openapi_common.get_api_key(auto_login=False),'secret')

    def test_host_contracts(self):
        root = Path(__file__).resolve().parents[1]
        skill = (root/'SKILL.md').read_text()
        self.assertNotIn('required: true', skill)
        text = (root/'references/openapi-workflow.md').read_text()
        for term in ['定时任务','频率和费用','agent_pending_action','附件','团队积分','规划本身','主题、受众','禁止重发','报价缺失','网页',
                     'estimated_credit_range','reserve_credits','max_credits','billing_notice','不得轮询积分接口']:
            self.assertIn(term,text)
        prompt = (root/'agents/openai.yaml').read_text()
        self.assertLess(len(prompt),500)
        self.assertNotIn('--video-model',prompt)

    def test_read_timeout(self):
        with patch('_openapi_common.get_chat_result',side_effect=TimeoutError()):
            result = _openapi_common.poll_chat_result('c')
            self.assertEqual(result['conversation_id'],'c')
            self.assertEqual(result['status'],'running')

    def test_origin(self):
        for base in ['https://other.test', None]:
            with self.subTest(base=base), TemporaryDirectory() as tmp, patch.dict(os.environ, {'JUSTAI_OPENAPI_BASE_URL':'https://dev.test'}, clear=True):
                home = Path(tmp)
                (home/'.workbuddy/skills').mkdir(parents=True)
                (home/'.workbuddy/skills/xiaojia-openapi-chat.json').write_text(json.dumps({'base_url':base,'api_key':'wrong'}))
                (home/'.zshrc').write_text('export JUSTAI_OPENAPI_API_KEY="wrong"')
                with self.assertRaises(SystemExit):
                    _openapi_common.get_api_key(home=home, auto_login=False)
                self.assertEqual(_openapi_common.get_base_url(), 'https://dev.test')

    def test_text_and_actions(self):
        from urllib.error import HTTPError
        with patch('_openapi_common.get_api_key',return_value='test'), patch('_openapi_common.open_json') as send:
            text = _openapi_common.chat_response({'status':'completed','text':'问题'},'c',True)
            send.assert_not_called()
            self.assertEqual(text['text'],'问题')
            card = {'status':'completed','content_type':'agent_pending_action','result':{'private':1}}
            send.side_effect = HTTPError('https://example.test',404,'missing',{},None)
            web = _openapi_common.chat_response(card,'c')
            self.assertNotIn('result',web)
            self.assertIn('web_url',web)
            send.side_effect = None
            for state in [{'job_id':'j'},{'generation_status':'completed'},{'action':{'status':'rejected'}}]:
                send.return_value = {'status':'ok','action':{'action_id':'a'},**state}
                self.assertEqual(_openapi_common.chat_response(card,'c')['status'],'ok')

    def test_model_stream(self):
        frames = b'event: meta\ndata: {"conversation_id":"c"}\n\n'
        with patch('_openapi_common.get_api_key',return_value='test'), patch('urllib.request.urlopen',return_value=io.BytesIO(frames)) as send:
            result = _openapi_common.submit_chat('test',options={'language':'en'})
            self.assertTrue(send.call_args.args[0].full_url.endswith('/chat_stream'))
            self.assertRegex(result['message'], '结果未知.*不要重发.*chat_result.py')
            self.assertEqual(result['conversation_id'],'c')
            self.assertEqual(result['status'],'running')

    def test_disconnects(self):
        from http.client import IncompleteRead
        for error in [IncompleteRead(b'x'), UnicodeDecodeError('utf-8', b'\xff', 0, 1, '截断')]:
            with patch('_openapi_common.get_chat_result', side_effect=error):
                self.assertEqual(_openapi_common.poll_chat_result('c')['status'], 'running')
            with patch('_openapi_common.open_json', side_effect=error), patch('_openapi_common.get_api_key', return_value='test'):
                self.assertEqual(_openapi_common.chat_response({'content_type':'agent_pending_action'}, 'c')['status'], 'running')

    def test_login_cleanup(self):
        import login
        with TemporaryDirectory() as tmp, patch.dict(os.environ, {'HOME': tmp}, clear=True), patch('sys.argv',['login','status']):
            path = Path(tmp)/'.workbuddy/skills/xiaojia-openapi-chat.pending.json'
            path.parent.mkdir(parents=True)
            for raw in ['{', json.dumps({'base':_openapi_common.DEFAULT_BASE_URL,'token':'x'})]:
                path.write_text(raw)
                with patch('login.get_login_result', return_value={'status':'expired'}), self.assertRaises(SystemExit):
                    login.main()
                self.assertFalse(path.exists())

    def test_sse_followup(self):
        raw = 'event: meta\ndata: {"conversation_id":"c"}\n\nevent: message\ndata: {"content":"问题"}\n\nevent: done\ndata: {"finish_reason":"stop"}\n\n'
        with patch('urllib.request.urlopen', return_value=io.BytesIO(raw.encode())) as send:
            result = _openapi_common.stream_chat({'image_model':'i'},'test',30)
            self.assertEqual(result['text'],'问题')
            self.assertEqual(result['status'],'completed')
            send.assert_called_once()

    def test_nonplan_options(self):
        for option in ['--language','--text-model','--image-model','--team-id','--reference-conversation-id','--billing-mode']:
            with patch('sys.argv',['video','result','--conversation-id','c',option,'team']), patch('video.get_api_key') as key, contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                video.main()
            key.assert_not_called()

    def test_scheduled(self):
        import scheduled_tasks
        with patch('scheduled_tasks.get_api_key',return_value='test'),patch('scheduled_tasks.open_json',return_value={'status':'ok'}) as send, contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            with patch('sys.argv',['tasks','delete','ast_1']), self.assertRaises(SystemExit):
                scheduled_tasks.main()
            send.assert_not_called()
            for operation in ['pause','resume','detail','delete']:
                with patch('sys.argv',['tasks',operation,'ast_1']+(['--confirm'] if operation in ('delete', 'resume') else [])):
                    scheduled_tasks.main()
                    self.assertEqual(json.loads(send.call_args.args[0].data),{'task_id':'ast_1'})
                    self.assertTrue(send.call_args.args[0].full_url.endswith('/scheduled_tasks/'+operation))

    def test_delivery(self):
        frames = [('meta',{'conversation_id':'c'}),('result',{'data':[],'files':[{'name':'报告','url':'https://example.org/f'}],'scheduled_tasks':[{'task_id':'ast_1'}]}),('error',{'code':'insufficient_credits','can_top_up':False}),('done',{'finish_reason':'error'})]
        raw = ''.join(f'event: {event}\ndata: {json.dumps(data)}\n\n' for event,data in frames)
        with patch('urllib.request.urlopen',return_value=io.BytesIO(raw.encode())):
            result = _openapi_common.stream_chat({},'test',20)
            self.assertEqual(result['status'],'error')
            self.assertEqual(result['files'][0]['name'],'报告')
            self.assertEqual(result['scheduled_tasks'][0]['task_id'],'ast_1')

    def test_live_card(self):
        card = {'type':'video_confirmation','action_id':'a','revision':3}
        result = {'status':'input_required','input_required':card,'content_type':'agent_pending_action',
                  'result':{'private':1},'scheduled_tasks':[{'task_id':'ast_1'}]}
        with patch('_openapi_common.get_chat_result',return_value=result),patch('_openapi_common.open_json') as send:
            actual = _openapi_common.poll_chat_result('c')
            self.assertEqual(actual['input_required'],card)
            self.assertIsNone(actual['result'])
            self.assertEqual(actual['scheduled_tasks'][0]['task_id'],'ast_1')
            send.assert_not_called()

    def test_submission_timeout(self):
        for module, args in [(chat, ['chat']), (video, ['video', 'plan'])]:
            for cid in ['', 'c1']:
                with self.subTest(args=args, cid=cid), patch('sys.argv', args + ['--message', '需求', '--conversation-id', cid]), \
                        patch.dict(os.environ, {'JUSTAI_OPENAPI_API_KEY': 'test'}), \
                        patch('urllib.request.urlopen', side_effect=TimeoutError()) as request, contextlib.redirect_stdout(io.StringIO()) as output:
                    self.assertEqual(module.main(), 2)
                    request.assert_called_once()
                    result = json.loads(output.getvalue())
                    self.assertEqual(result['submission_status'], 'unknown')
                    self.assertIn('结果未知', result['message'])
                    self.assertIn('不要重发', result['message'])
                    self.assertIn('chat_result.py --conversation-id c1' if cid else '历史会话', result['message'])
                    self.assertEqual(result.get('conversation_id') or '', cid)

    def test_named_model(self):
        for name in ['references/openapi-workflow.md']:
            text = (Path(__file__).resolve().parents[1] / name).read_text()
            for phrase in ['点名视频模型', 'params.model', '不得批准', '历史会话']:
                self.assertIn(phrase, text)
        card = {'status':'input_required', 'input_required':{'action':{'params':{'model':'mini'}}}}
        with patch('sys.argv',['video','plan','--message','宣传','--video-model','seed']), \
                patch('video.get_api_key',return_value='test'),patch('video.stream_chat',return_value=card),contextlib.redirect_stdout(io.StringIO()) as output:
            video.main()
            self.assertIn('不得批准', json.loads(output.getvalue())['message'])
