"""Agrega ?v=<versión> a los scripts y a los imports para que el navegador
no use copias viejas (caché) después de publicar cambios.
Uso: python3 actualizar_version.py   (antes de cada publicación)"""
import re, pathlib, datetime
v = datetime.datetime.now().strftime('%Y%m%d%H%M')
raiz = pathlib.Path(__file__).parent
for f in list(raiz.glob('*.html')) + list(raiz.glob('js/*.js')):
    s = f.read_text(encoding='utf-8')
    n = re.sub(r'((?:src|href)="(?:js|css)/[\w-]+\.(?:js|css))(\?v=\d+)?"', rf'\1?v={v}"', s)
    n = re.sub(r"(from '\./[\w-]+\.js)(\?v=\d+)?'", rf"\1?v={v}'", n)
    n = re.sub(r"(import\('\./[\w-]+\.js)(\?v=\d+)?'", rf"\1?v={v}'", n)
    n = re.sub(r"(from '\./js/[\w-]+\.js)(\?v=\d+)?'", rf"\1?v={v}'", n)
    if n != s: f.write_text(n, encoding='utf-8'); print('actualizado:', f.name)
print('versión', v)
