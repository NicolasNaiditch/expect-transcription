#!/usr/bin/env python3
"""Dessine l'icône Windows d'Expect Transcription : build/icon.ico (16 à 256 px).

L'icône Mac (build/icon.png) est une tuile presque blanche : sous Windows, en 16 et 32 px dans
l'Explorateur, on ne voyait qu'un micro minuscule sur du blanc (essai du 9 décembre 2026).
Ici, tuile pleine au bleu de l'icône, micro et lignes en blanc, et un dessin simplifié pour les
petites tailles (16 px : le micro seul). Mêmes couleurs que l'icône Mac.

Usage : python3 scripts/dessiner-icone-windows.py [--apercu dossier]
Dépend de Pillow seulement. Le résultat est commité : la construction n'en a pas besoin.
"""
import argparse
import os
import sys

from PIL import Image, ImageDraw

BLEU_HAUT = (10, 118, 190)
BLEU_BAS = (0, 88, 150)
BLANC = (255, 255, 255, 255)
BLANC_DOUX = (255, 255, 255, 190)
CYAN = (124, 213, 222, 255)
GRILLE = (0, 102, 168, 150)
TAILLES = (256, 128, 64, 48, 32, 24, 16)
SUR = 8  # suréchantillonnage


def tuile(d, s, marge):
    m = marge * s
    haut, bas = m, 256 * s - m
    for y in range(int(haut), int(bas)):
        t = (y - haut) / (bas - haut)
        couleur = tuple(round(a + (b - a) * t) for a, b in zip(BLEU_HAUT, BLEU_BAS)) + (255,)
        d.line([(0, y), (256 * s, y)], fill=couleur)


def micro(d, s, cx, haut, echelle, grille):
    """Micro de studio : capsule, arceau, pied ; dessiné dans l'espace 256."""
    def r(v):
        return v * s

    w, h = 60 * echelle, 98 * echelle
    d.rounded_rectangle([r(cx - w / 2), r(haut), r(cx + w / 2), r(haut + h)], radius=r(w / 2), fill=BLANC)
    if grille:
        for i in range(3):
            y = haut + (22 + i * 16) * echelle
            d.rounded_rectangle([r(cx - 17 * echelle), r(y), r(cx + 17 * echelle), r(y + 7 * echelle)],
                                radius=r(3.5 * echelle), fill=GRILLE)
    trait = 14 * echelle
    ray = 48 * echelle
    cy = haut + h - 22 * echelle
    d.arc([r(cx - ray), r(cy - ray), r(cx + ray), r(cy + ray)], 0, 180, fill=BLANC, width=round(r(trait)))
    for sx in (cx - ray, cx + ray - trait):
        d.rounded_rectangle([r(sx), r(cy - 26 * echelle), r(sx + trait), r(cy + 2)], radius=r(trait / 2), fill=BLANC)
    pied_haut = cy + ray - 2 * echelle
    d.rectangle([r(cx - trait / 2), r(pied_haut), r(cx + trait / 2), r(pied_haut + 26 * echelle)], fill=BLANC)
    d.rounded_rectangle([r(cx - 30 * echelle), r(pied_haut + 22 * echelle), r(cx + 30 * echelle),
                         r(pied_haut + 22 * echelle + trait)], radius=r(trait / 2), fill=BLANC)


def lignes(d, s, gauche, rangs, epaisseur):
    for y, longueur, couleur, accent in rangs:
        d.rounded_rectangle([gauche * s, y * s, (gauche + longueur) * s, (y + epaisseur) * s],
                            radius=epaisseur * s / 2, fill=couleur)
        if accent:
            debut = gauche + longueur + epaisseur * 0.6
            d.rounded_rectangle([debut * s, y * s, (debut + accent) * s, (y + epaisseur) * s],
                                radius=epaisseur * s / 2, fill=CYAN)


def dessiner(taille):
    s = SUR * taille / 256
    toile = Image.new('RGBA', (256 * SUR * taille // 256,) * 2, (0, 0, 0, 0))
    fond = Image.new('RGBA', toile.size, (0, 0, 0, 0))
    tuile(ImageDraw.Draw(fond), s, 0)
    masque = Image.new('L', toile.size, 0)
    marge = 8 if taille >= 48 else 4 if taille >= 24 else 0
    rayon = 54 if taille >= 48 else 46
    ImageDraw.Draw(masque).rounded_rectangle([marge * s, marge * s, (256 - marge) * s, (256 - marge) * s],
                                             radius=rayon * s, fill=255)
    toile.paste(fond, (0, 0), masque)
    d = ImageDraw.Draw(toile)
    if taille >= 48:
        micro(d, s, 88, 50, 1.0, grille=taille >= 64)
        lignes(d, s, 150, [(70, 70, BLANC, 0), (110, 50, BLANC, 0), (150, 70, BLANC_DOUX, 0),
                          (190, 36, BLANC_DOUX, 22)], 20)
    elif taille >= 24:
        micro(d, s, 84, 40, 1.14, grille=False)
        lignes(d, s, 156, [(84, 72, BLANC, 0), (134, 50, BLANC, 0), (184, 34, BLANC_DOUX, 26)], 28)
    else:
        micro(d, s, 128, 25, 1.3, grille=False)
    return toile.resize((taille, taille), Image.LANCZOS)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--apercu', help='écrit aussi chaque taille en PNG dans ce dossier')
    args = p.parse_args()
    ici = os.path.dirname(os.path.abspath(__file__))
    images = [dessiner(t) for t in TAILLES]
    sortie = os.path.join(ici, '..', 'build', 'icon.ico')
    images[0].save(sortie, format='ICO', sizes=[(t, t) for t in TAILLES], append_images=images[1:])
    if args.apercu:
        os.makedirs(args.apercu, exist_ok=True)
        for t, im in zip(TAILLES, images):
            im.save(os.path.join(args.apercu, f'icone-{t}.png'))
    print(os.path.normpath(sortie))


if __name__ == '__main__':
    sys.exit(main())
