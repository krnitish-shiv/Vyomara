#!/usr/bin/env python3
"""Split one TypeScript file into several by line ranges, without changing code.

Used by Step R (docs/code-organisation.md). Every top-level declaration keeps
its text; the script only adds `export` where another piece needs the name,
writes the import lines each piece needs (from the original imports and from
sibling pieces), and turns the original file into an index that re-exports
what it used to export.

    python3 scripts/split-module.py plan.json

plan.json:
    {
      "source": "src/tools/filesystem/index.ts",
      "header_end": 17,                      # last line of the import block
      "pieces": {
        "src/tools/filesystem/paths.ts": {"doc": "…", "ranges": [[18, 403]]},
        …
      }
    }
Lines not covered by any piece (after the header) must be blank.
"""
import json
import os
import re
import sys

DECL = re.compile(
    r'^(export\s+)?(?:declare\s+)?(?:abstract\s+)?(async\s+function\*?|function\*?|class|interface|type|const|let|enum)\s+([A-Za-z_$][\w$]*)',
)
IMPORT = re.compile(r"^import\s+(type\s+)?(.+?)\s+from\s+'([^']+)';\s*$", re.S)


def rel(from_file, to_file):
    r = os.path.relpath(to_file, os.path.dirname(from_file)).replace(os.sep, '/')
    return r if r.startswith('.') else './' + r


def parse_imports(header_lines, source):
    """name → (spec resolved to absolute path or bare, is_type, original_name, kind)."""
    text = '\n'.join(header_lines)
    stmts = re.findall(r"^import[\s\S]+?;\s*$", text, re.M)
    names = {}
    for stmt in stmts:
        m = IMPORT.match(stmt.strip())
        if not m:
            raise SystemExit(f'cannot parse import: {stmt}')
        all_type, clause, spec = m.group(1), m.group(2).strip(), m.group(3)
        target = os.path.normpath(os.path.join(os.path.dirname(source), spec)) if spec.startswith('.') else spec
        if clause.startswith('* as '):
            names[clause[5:].strip()] = (target, bool(all_type), None, 'ns')
            continue
        default = None
        if not clause.startswith('{'):
            default, _, clause = clause.partition(',')
            names[default.strip()] = (target, bool(all_type), None, 'default')
            clause = clause.strip()
        if clause:
            for part in clause.strip('{} \n').split(','):
                part = part.strip()
                if not part:
                    continue
                is_type = bool(all_type) or part.startswith('type ')
                part = part[5:].strip() if part.startswith('type ') else part
                orig, _, alias = part.partition(' as ')
                names[(alias or orig).strip()] = (target, is_type, orig.strip(), 'named')
    return names


def strip_strings_and_comments(text):
    text = re.sub(r'/\*[\s\S]*?\*/', ' ', text)
    text = re.sub(r'//[^\n]*', ' ', text)
    text = re.sub(r"'(?:[^'\\\n]|\\.)*'", "''", text)
    text = re.sub(r'"(?:[^"\\\n]|\\.)*"', '""', text)
    return text.replace('...', ' ')


def uses(text, name):
    return re.search(r'(?<![\w$.])' + re.escape(name) + r'(?![\w$])', strip_strings_and_comments(text)) is not None


def main():
    plan = json.load(open(sys.argv[1]))
    source = plan['source']
    lines = open(source).read().split('\n')
    header = lines[: plan['header_end']]
    imports = parse_imports(header, source)

    pieces = {}
    covered = set()
    for path, spec in plan['pieces'].items():
        body = []
        for a, b in spec['ranges']:
            body.extend(lines[a - 1 : b])
            covered.update(range(a, b + 1))
            body.append('')
        pieces[path] = {'doc': spec.get('doc', ''), 'body': body}
    for n in range(plan['header_end'] + 1, len(lines) + 1):
        if n not in covered and lines[n - 1].strip():
            raise SystemExit(f'line {n} not covered: {lines[n - 1][:80]}')

    # declarations per piece
    owner, kinds, exported = {}, {}, set()
    for path, p in pieces.items():
        for line in p['body']:
            m = DECL.match(line)
            if m:
                name = m.group(3)
                if name in owner and owner[name] != path:
                    raise SystemExit(f'{name} declared in two pieces')
                owner[name] = path
                kinds[name] = m.group(2)
                if m.group(1):
                    exported.add(name)

    needs_export = set()
    for path, p in pieces.items():
        text = '\n'.join(p['body'])
        sibling = {}
        for name, home in owner.items():
            if home != path and uses(text, name):
                sibling.setdefault(home, []).append(name)
                needs_export.add(name)
        ext = {}
        for name, (target, is_type, orig, kind) in imports.items():
            if uses(text, name):
                ext.setdefault((target, kind), []).append((name, is_type, orig))
        out = []
        if p['doc']:
            out.append(f"/** {p['doc']} */")
        for (target, kind), items in sorted(ext.items(), key=lambda kv: kv[0][0]):
            spec = rel(path, target) if os.path.isabs(target) or target.startswith(('src', 'test')) or os.path.exists(target) else target
            if kind == 'ns':
                name, is_type, _ = items[0]
                out.append(f"import {'type ' if is_type else ''}* as {name} from '{spec}';")
            elif kind == 'default':
                name, is_type, _ = items[0]
                out.append(f"import {'type ' if is_type else ''}{name} from '{spec}';")
            else:
                all_type = all(t for _, t, _ in items)
                parts = []
                for name, is_type, orig in sorted(items, key=lambda i: i[0].lower()):
                    label = name if orig == name else f'{orig} as {name}'
                    parts.append(label if all_type or not is_type else f'type {label}')
                out.append(f"import {'type ' if all_type else ''}{{ {', '.join(parts)} }} from '{spec}';")
        for home, names in sorted(sibling.items()):
            all_type = all(kinds[n] in ('interface', 'type') for n in names)
            parts = [n if all_type or kinds[n] not in ('interface', 'type') else f'type {n}' for n in sorted(names, key=str.lower)]
            out.append(f"import {'type ' if all_type else ''}{{ {', '.join(parts)} }} from '{rel(path, home)}';")
        p['imports'] = out

    for path, p in pieces.items():
        body = []
        for line in p['body']:
            m = DECL.match(line)
            if m and not m.group(1) and m.group(3) in needs_export:
                line = 'export ' + line
            body.append(line)
        while body and not body[-1].strip():
            body.pop()
        while body and not body[0].strip():
            body.pop(0)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'w').write('\n'.join(p['imports'] + [''] + body) + '\n')

    # the original file becomes an index re-exporting its old public names
    by_home = {}
    for name in sorted(exported, key=str.lower):
        by_home.setdefault(owner[name], []).append(name)
    index = [plan.get('index_doc', '/** Public API of this module. Other modules import only this file. */')]
    for home, names in sorted(by_home.items()):
        parts = [f'type {n}' if kinds[n] in ('interface', 'type') else n for n in names]
        index.append(f"export {{ {', '.join(parts)} }} from '{rel(source, home)}';")
    open(source, 'w').write('\n'.join(index) + '\n')
    print(f'split {source} into {len(pieces)} piece(s); {len(needs_export)} name(s) newly shared')


if __name__ == '__main__':
    main()
