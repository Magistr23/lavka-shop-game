"""Export only this test-task's user-visible dialogue from an actual Codex JSONL.
Usage: python scripts/extract-ai-history.py <path-to-session.jsonl>
Does not export hidden reasoning, tool payloads, earlier work, or credentials.
"""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
out = [
    '# Фактическая история работы с ИИ\n',
    'Источник: локальный журнал Codex JSONL. Экспортированы реальные сообщения пользователя и видимые ответы ассистента, начиная с запроса о тестовом задании. Порядок сохранён. Это не выдуманная реконструкция.\n',
    'Ограничения полноты: не включены системные инструкции, внутренние рассуждения, технические вызовы инструментов/их сырые ответы и более ранняя рабочая переписка, не относящаяся к тестовому. Инструкции рабочей среды и доступы к репозиториям также исключены. Почты и локальные персональные пути обезличены. Полный сырой журнал не прилагается: он содержит посторонние рабочие сведения и секреты. Изменения кода и проверяемые тесты находятся в репозитории.\n',
    'Модель разработки: Codex (GPT-5). Во время игры платные ИИ или другие API не вызываются.\n',
]
started = False
count = 0
with Path(sys.argv[1]).open(encoding='utf-8') as stream:
    for line in stream:
        record = json.loads(line)
        if record.get('type') != 'response_item':
            continue
        payload = record.get('payload', {})
        role = payload.get('role')
        if role not in ('user', 'assistant') or payload.get('type') != 'message':
            continue
        if role == 'assistant' and payload.get('phase') not in ('commentary','final_answer'):
            continue
        text = '\n'.join(c.get('text','') for c in payload.get('content',[]) if c.get('type') in ('input_text','output_text'))
        if role == 'user' and 'слушай, мне дали тестовую задачу, для вакансии' in text.lower():
            started = True
        if not started or not text.strip():
            continue
        if '# AGENTS.md instructions' in text or '<environment_context>' in text:
            continue
        text = re.sub(r'[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}', '[почта удалена]', text)
        text = re.sub(r'(?:ghp_[A-Za-z0-9]+|github_pat_[A-Za-z0-9_]+)', '[секрет удалён]', text)
        text = re.sub(r'[A-Za-z]:[\\/](?:Users[\\/][^\s\\/]+)', '[профиль пользователя]', text)
        count += 1
        out.append(f'## {count}. {"Пользователь" if role == "user" else "Codex"}\n\n{text.strip()}\n')
if not count:
    raise SystemExit('Task start not found; no history written')
(root/'docs'/'AI_HISTORY.md').write_text('\n'.join(out),encoding='utf-8',newline='\n')
print(f'Actual task dialogue: {count} messages exported; no raw tool payloads')
