#!/usr/bin/env python3
"""stage4 빌드: src/* → dist/index.html (단일 파일) + deploy/index.txt(=정적 워커용 텍스트 모듈)"""
import pathlib, shutil, sys

here = pathlib.Path(__file__).resolve().parent
src = here / 'src'
dist = here / 'dist'
deploy = here / 'deploy'

html = (src / 'index.html').read_text(encoding='utf-8')
css = (src / 'style.css').read_text(encoding='utf-8')
data = (src / 'data.js').read_text(encoding='utf-8')
app = (src / 'app.js').read_text(encoding='utf-8')

for token in ('/*__CSS__*/', '/*__DATA__*/', '/*__APP__*/'):
    if token not in html:
        sys.exit('placeholder missing: ' + token)

out = html.replace('/*__CSS__*/', css)
# 스크립트 안에서 </script>가 나오면 조기 종료되므로 분리 표기로 치환
out = out.replace('/*__DATA__*/', data.replace('</script>', '<\\/script>'))
out = out.replace('/*__APP__*/', app.replace('</script>', '<\\/script>'))

dist.mkdir(exist_ok=True)
(deploy).mkdir(exist_ok=True)
(dist / 'index.html').write_text(out, encoding='utf-8')
(deploy / 'index.txt').write_text(out, encoding='utf-8')
print('built', len(out.encode('utf-8')), 'bytes')
