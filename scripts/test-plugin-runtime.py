#!/usr/bin/env python3
"""用内置示例验证真实的 Go 服务与 Deno。只能在全新的一次性本地实例上运行。"""

import argparse
from contextlib import contextmanager, nullcontext
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import tempfile
import time


PLUGIN = 'examples.echo'
DETAIL = '/plugins/' + PLUGIN
CALL = '/plugins/tools/call'


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


class Instance:
    def __init__(self, url):
        match = re.fullmatch(r'http://127\.0\.0\.1:([0-9]{1,5})', url)
        check(match and 0 < int(match[1]) <= 65535, '只接受带端口的本地测试实例')
        self.port = int(match[1])
        self.token = None
        self.stage = '启动服务'

    def api(self, path, body=None, method=None, expected=200):
        method = method or ('GET' if body is None else 'POST')
        headers = {'Content-Type': 'application/json'}
        if self.token:
            headers['Authorization'] = 'Bearer ' + self.token
        started = time.monotonic()
        conn = HTTPConnection('127.0.0.1', self.port, timeout=45)
        try:
            conn.request(method, '/api/v1' + path, json.dumps(body) if body is not None else None, headers)
            response = conn.getresponse()
            if response.status != expected:
                elapsed = time.monotonic() - started
                raise RuntimeError(f'{self.stage}，{method} {path} 耗时 {elapsed:.2f} 秒，'
                                   f'返回 HTTP {response.status}，期望 {expected}')
            if expected < 300:
                return json.load(response)['data']
        except ConnectionRefusedError:
            raise
        except (HTTPException, OSError, ValueError, KeyError) as error:
            elapsed = time.monotonic() - started
            raise RuntimeError(f'{self.stage}，{method} {path} 耗时 {elapsed:.2f} 秒，'
                               f'通信错误 {type(error).__name__}') from None
        finally:
            conn.close()

    def install(self):
        self.stage = '注册一次性账号'
        account = {'username': 'echo' + secrets.token_hex(6), 'password': secrets.token_urlsafe(24)}
        registered = self.api('/auth/register', account, expected=201)
        check(registered['user']['role'] == 'admin', '不是全新实例，停止验收')
        self.token = self.api('/auth/login', account)['access_token']
        self.stage = '检查运行时与离线目录'
        check(self.api('/plugins')['runtimeAvailable'], 'Deno 运行时不可用')
        entries = self.api('/plugins/catalog')['entries']
        sample = next((e for e in entries if e['manifest']['id'] == PLUGIN
                       and e['origin'] == 'official' and not e.get('url')), None)
        check(sample, '未找到随应用分发的离线回显示例')
        self.stage = '安装回显插件'
        manifest = sample['manifest']
        self.api('/plugin-admin/catalog/install', {
            'id': PLUGIN, 'version': manifest['version'], 'sha256': sample['sha256'],
        })
        state = self.api(DETAIL)
        check(not state['enabled'] and state['digest'] == sample['sha256'], '安装状态或摘要不符')
        check(set(manifest['permissions']) == {'storage.read', 'storage.write'}, '示例权限与预期不同')
        self.stage = '授权并启用回显插件'
        return self.api(DETAIL, {
            'enabled': True, 'grants': manifest['permissions'], 'config': {'test': 'echo'},
            'revision': state['revision'],
        }, 'PUT')

    def invoke(self, text):
        self.stage = text + '，发现工具并创建确认卡片'
        tools = [t for t in self.api('/plugins/tools')['tools'] if t.get('pluginId') == PLUGIN]
        check(len(tools) == 1, '没有找到唯一的回显工具')
        card = self.api(CALL, {'name': tools[0]['name'], 'arguments': {'text': text}})
        confirm = {'confirmation_token': card['confirmation_token']}
        self.stage = text + '，确认并执行 Deno 工具'
        result = self.api(CALL, confirm)['result']
        check(result['text'] == text, '回显工具没有返回原文')
        check(self.api(DETAIL)['runtimeStatus'] == 'running', 'Deno 会话没有启动')
        self.stage = text + '，复用已消费的确认凭证'
        self.api(CALL, confirm, expected=409)

    def verify_storage(self, state, text):
        self.stage = '核对插件存储'
        result = self.api(DETAIL + '/rpc', {
            'method': 'storage.get', 'args': {'key': 'last'}, 'revision': state['revision'],
        })
        check(result['value'] == text, '插件存储内容不符')

    def disable(self, state):
        self.stage = '停用插件并核对工具列表'
        disabled = self.api(DETAIL, {'enabled': False, 'revision': state['revision']}, 'PUT')
        check(disabled['status'] == 'disabled' and not disabled.get('runtimeStatus'), '停用后仍有运行会话')
        tools = self.api('/plugins/tools')['tools']
        check(not any(t.get('pluginId') == PLUGIN for t in tools), '停用后工具仍可见')


@contextmanager
def serve(instance, executable, data):
    # 每轮重启复用同一临时数据目录。密钥也由这个目录中的实例自行生成和恢复。
    env = {**os.environ, 'MARKVAULT_ADDR': f'127.0.0.1:{instance.port}', 'MARKVAULT_DATA_DIR': data,
           'ALLOW_REGISTRATION': 'true', 'JWT_SECRET': '', 'ENCRYPTION_KEY': '',
           'TMP': data, 'TEMP': data, 'TMPDIR': data}
    work = Path(data) / 'work'
    work.mkdir(exist_ok=True)
    process = subprocess.Popen([executable], env=env, cwd=work,
                               creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    try:
        deadline = time.monotonic() + 30
        while True:
            check(process.poll() is None, '测试服务意外退出')
            try:
                if instance.api('/health')['status'] == 'ok':
                    break
            except ConnectionRefusedError:
                pass
            check(time.monotonic() < deadline, '测试服务启动超时')
            time.sleep(0.2)
        yield
    finally:
        if process.poll() is None:
            process.terminate()
        try:
            process.wait(timeout=25)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
            raise
        if os.name != 'nt':
            check(process.returncode == 0, '测试服务未正常退出')
        else:
            # Windows 强制终止宿主，给 Deno 一点时间处理管道关闭、释放临时文件。
            deadline = time.monotonic() + 5
            while True:
                try:
                    work.rmdir()
                    break
                except PermissionError:
                    check(time.monotonic() < deadline, '测试实例退出后临时目录仍被占用')
                    time.sleep(0.1)


def exercise(instance, restart):
    with restart():
        state = instance.install()
        check(state['runtimeStatus'] == 'idle', '启用后应等待首次调用')
        instance.invoke('首次调用')
        instance.verify_storage(state, '首次调用')
        if restart is nullcontext:
            instance.disable(state)
            print('通过离线安装、真实 Deno 调用、确认、存储和停用检查')
            return
    instance.stage = '服务重启与插件状态恢复'
    with restart():
        restored = instance.api(DETAIL)
        for key in ('revision', 'config', 'grants', 'enabled', 'digest', 'origin'):
            check(restored[key] == state[key], f'重启后插件 {key} 发生变化')
        check(restored['runtimeStatus'] == 'idle', '重启后应按需恢复会话')
        instance.verify_storage(restored, '首次调用')
        instance.invoke('重启后调用')
        instance.verify_storage(restored, '重启后调用')
        instance.disable(restored)
    print('通过离线安装、真实 Deno 调用、确认、存储、进程重启恢复和停用检查')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--url', help='已有一次性空实例的 http://127.0.0.1:端口，会创建首个账号')
    mode.add_argument('--executable', type=Path, help='启动指定的 Go 程序，并验证完整服务重启')
    args = parser.parse_args()
    if args.url:
        exercise(Instance(args.url), nullcontext)
        return
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        instance = Instance(f'http://127.0.0.1:{listener.getsockname()[1]}')
    with tempfile.TemporaryDirectory(prefix='markvault-echo-') as data:
        exercise(instance, lambda: serve(instance, args.executable.resolve(), data))


if __name__ == '__main__':
    main()
