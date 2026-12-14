# Generates src/cities.json: one hand-designed 32x22 district per city.
# '.' street  '=' bridge  '#' building  'P' park  'T' landmark  '~' water
import json
W, H = 32, 22

def blank(ch='#'):
    return [[ch] * W for _ in range(H)]

def street(g, x0, y0, x1, y1, ch='.'):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if g[y][x] == '~' and ch == '.':
                g[y][x] = '='
            elif g[y][x] != '=':
                g[y][x] = ch

def fill(g, x0, y0, x1, y1, ch):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            g[y][x] = ch

def rows(g):
    return [''.join(r) for r in g]

cities = {}

# New York: the plain grid, avenues every 6, streets every 5. Two park blocks, one landmark.
g = blank()
for x in range(W):
    for y in range(H):
        if x % 6 < 2 or y % 5 < 2:
            g[y][x] = '.'
fill(g, 26, 2, 29, 4, 'P')
fill(g, 14, 12, 17, 14, 'P')
fill(g, 20, 7, 23, 9, 'T')
cities['ny'] = {'name': 'New York', 'rows': rows(g)}

# London: the river cuts the map in two, three bridges, streets that stop short.
g = blank()
fill(g, 0, 10, 31, 11, '~')
for y0 in (0, 8, 12, 20):
    street(g, 0, y0, 31, y0 + 1)
street(g, 0, 4, 19, 5)
street(g, 12, 16, 31, 17)
for x0, y0, y1 in ((0, 0, 9), (0, 12, 21), (6, 0, 21), (12, 0, 9), (12, 12, 21), (18, 0, 21), (24, 0, 9), (24, 12, 21), (30, 0, 21)):
    street(g, x0, y0, x0 + 1, y1)
fill(g, 2, 2, 5, 7, 'P')
fill(g, 26, 2, 29, 7, 'T')
cities['london'] = {'name': 'London', 'rows': rows(g)}

# Bangkok: wide roads, a canal with three bridges, one-cell sois that dead-end at the water.
g = blank()
fill(g, 22, 0, 23, 21, '~')
for y0 in (0, 10, 20):
    street(g, 0, y0, 31, y0 + 1)
for x0 in (0, 14, 30):
    street(g, x0, 0, x0 + 1, 21)
for y in (5, 15):
    street(g, 0, y, 21, y)
    street(g, 24, y, 31, y)
for x in (7, 26):
    street(g, x, 0, x, 21)
fill(g, 9, 13, 12, 18, 'T')
fill(g, 2, 2, 5, 3, 'P')
cities['bangkok'] = {'name': 'Bangkok', 'rows': rows(g)}

# Mexico City: a grid every 5, and a huge open plaza.
g = blank()
for x in range(W):
    for y in range(H):
        if x % 5 < 2 or y % 6 < 2:
            g[y][x] = '.'
street(g, 11, 14, 20, 19)
fill(g, 15, 16, 16, 17, 'T')
fill(g, 2, 2, 3, 5, 'P')
fill(g, 27, 2, 28, 5, 'P')
for y in range(H):
    for x in (30, 31):
        g[y][x] = '.'
cities['mexico'] = {'name': 'Mexico City', 'rows': rows(g)}

# Oslo: the fjord along the bottom, a harbour road on the shore, the opera house sloping into the water,
# and two long straight tram streets (rows 8-9 across, columns 14-15 down) the trams run back and forth on.
g = blank()
fill(g, 0, 19, 31, 21, '~')
for y0 in (0, 8, 17):
    street(g, 0, y0, 31, y0 + 1)
street(g, 0, 13, 21, 13)
for x0 in (0, 7, 14, 22, 30):
    street(g, x0, 0, x0 + 1, 18)
street(g, 26, 2, 26, 16)
street(g, 3, 2, 3, 7)
fill(g, 23, 19, 28, 20, 'T')   # the opera roof runs into the fjord
fill(g, 16, 2, 21, 5, 'P')     # a park with a fountain
fill(g, 9, 10, 12, 12, 'P')
cities['oslo'] = {'name': 'Oslo', 'rows': rows(g)}

# Tokyo: small dense blocks, a park with a shrine in the middle.
g = blank()
for x in range(W):
    for y in range(H):
        if x % 5 < 2 or y % 4 < 2:
            g[y][x] = '.'
fill(g, 12, 10, 19, 11, 'P')
fill(g, 12, 6, 14, 7, 'P')
fill(g, 17, 6, 19, 7, 'P')
fill(g, 15, 6, 16, 7, 'T')
cities['tokyo'] = {'name': 'Tokyo', 'rows': rows(g)}

for k, c in cities.items():
    assert len(c['rows']) == H and all(len(r) == W for r in c['rows']), k
json.dump(cities, open('src/cities.json', 'w', encoding='utf-8'), indent=1)
for k, c in cities.items():
    print(k)
    print('\n'.join(c['rows']))
