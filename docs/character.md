# Your own character: how to draw it and put it in

**English** · [Русский](ru/character.md)

A character is 20 picture layers in the `character/` folder. The program moves them itself: it turns the head, blinks, sways the hair, changes the brows and the mouth. You do not need to draw any frames of movement.

![All the layers of the sample](layers.png)

## In short

1. Take the template [template.png](template.png) (1080×1440) and draw your character on it, or fit your picture to it.
2. Split the picture into the layers listed below and save each one as a separate PNG on the full canvas.
3. Replace the files in `character/`.
4. Run `python tools/pack.py`. It checks the layers and puts them into the program.
5. Run `python tools/faces.py faces.png` and look at every expression.
6. Build the program: `cargo build --release`.

You need Python with `numpy` and `pillow`, Chrome or Edge, any editor with layers (Krita, Photoshop, Clip Studio, Figma, Inkscape) and [Rust](how-it-works.md#building).

## Where to get the picture

Any picture of yours will do: drawn by hand, ordered from an artist, or made by an AI. Just make sure you have the right to use it.

**The program does the animation. An AI assistant can cut the picture into layers and paint in what was hidden.** The result depends on the model and on accuracy: the cleaner the eyes, lashes and hair are cut, the more alive the face looks. AI often gets small things wrong, so look at every layer yourself. It usually takes two or three rounds of fixes.

A picture that is easy to bring to life:

- the face looks straight ahead, the head is not tilted, the eyes look at you;
- the eyes are open, the mouth is closed;
- the shoulders are visible, the arms are down and do not cover the face;
- a plain background and even light, with no hard shadows on the face;
- the bangs do not cover the eyes completely.

## The template

![The template with measurements](template.png)

The numbers are pixels on a 1080×1440 canvas, counted from the top left corner. The program expects the eyes, the mouth and the neck in exactly these places, so it is easier to fit the picture to the template than to change the program. A small offset, up to 20 pixels, is fine.

## The layers

`-r` is on the left side of the picture, `-l` is on the right. The order is from bottom to top.

| File | What to draw | Can be left out |
|---|---|---|
| `back_hair` | the hair behind the head and neck, in one solid piece: the face will cover it | yes |
| `neck` | the neck; it goes under the chin at the top and under the clothes at the bottom | yes |
| `body` | clothes and shoulders down to the bottom edge of the canvas | yes |
| `ribbon` | a ribbon, a bow or a ponytail to the right of the head, it sways | yes |
| `locks` | strands of hair that lie over the shoulders | yes |
| `ears-r`, `ears-l` | whole ears, even if the hair covers them | yes |
| `earring-r`, `earring-l` | earrings, they swing from their top point | yes |
| `face` | the face **without eyes, brows and mouth**: plain skin, the nose, the blush. The forehead continues under the bangs | no |
| `hair_shadow` | the shadow of the bangs on the face: the shape of the bangs, moved down 10 to 16 pixels and blurred. The color does not matter | yes |
| `eyewhite-r`, `eyewhite-l` | the white of the eye without the iris. The program builds the eyelids from its edges | no |
| `irides-r`, `irides-l` | the iris with the pupil and highlights, **a full circle**, even where the eyelid covers it | no |
| `eyelash-r`, `eyelash-l` | the upper lash line along the edge of the white, the eyelid crease above it, a thin line of the lower eyelid | no |
| `eyebrow-r`, `eyebrow-l` | the brows | no |
| `front_hair` | the bangs and the strands next to the face | no |

You do not need to draw a mouth, the program draws it. Its colors are at the top of `ui/mouth.js`: change them if your character has a different skin tone.

## Rules that keep the face from breaking

1. **Every file is the whole 1080×1440 canvas** with a transparent background. Do not crop a layer to the drawing.
2. **Paint in what is hidden.** The head turns, and then the forehead shows from under the bangs, and the hair and neck from under the face. If nothing is there, you will see a hole.
3. **The upper lash line is unbroken and at least 4 pixels thick.** The eye closes along it. Leave a gap of at least 2 pixels between it and the eyelid crease.
4. **No traces of eyes, brows or mouth on the face layer.** Otherwise a second eye will show through when the character blinks.
5. **No white fringe.** If you cut a layer out of a picture on a light background, clean its edge.
6. **Do not draw the shadow of the chin on the neck,** the program adds it.
7. **Leave room at the sides:** at least 40 pixels from the hair to the edge of the canvas, because the strands sway.

## Putting it in

```powershell
pip install numpy pillow
python tools/pack.py
python tools/faces.py faces.png
cargo build --release
```

`pack.py` tells you if a layer is missing, the size is wrong or the eyes are not in place. `faces.py` draws eight faces with the same code the program uses, so you can check them without building.

The sample is a single file, `character/sample.svg`. If you draw in SVG, name the top groups after the layers and run `python tools/svg.py character/yours.svg`. It makes all the PNG files for you and overwrites the old ones.

## If something looks wrong

| What you see | Why | What to do |
|---|---|---|
| The eye does not close, or it tears | the lash line is thin, broken, or merged with the crease | make the line unbroken, 4 pixels or more, and separate the crease |
| A second eye shows when it blinks | the eyes are still on the `face` layer | paint them over with skin |
| The mouth is in the wrong place | the face is higher, lower or bigger than the template | fit the picture to the template |
| There is a light fringe around the face | the background got into the edge of the layer | clean the edge |
| There is a hole when the head turns | nothing is painted under the upper layer | paint in the hair, the forehead or the neck |
| The lips do not match the skin | the mouth colors are made for light skin | change the colors at the top of `ui/mouth.js` |
| The ribbon moves in a strange way | it is not to the right of the head | move it to the right, to x = 730–890, or remove the layer |

## A request for an AI assistant

If an AI with access to your files is going to cut the picture, you can give it this text:

> Read docs/character.md. Take my picture `picture.png` and turn it into character layers for the character folder. Fit it to docs/template.png. Paint in everything that is hidden under the upper layers. Make the face without eyes, brows and mouth. Then run tools/pack.py and tools/faces.py, look at all eight faces and fix the flaws: fringes, holes, traces of a second eye. Show me the sheet of faces before you build the program.

## If the proportions are completely different

The places of the face are written in four files:

- `ui/rig.js`: the center of the head `CX`, the pivot of the neck `NECK_Y`, the height of the eyes (330), the nose (547, 400), the jaw (462);
- `ui/mouth.js`: the place and size of the mouth, `BOX`, `CX` and the height around 454;
- `ui/life.js`: where the character looks from, `EYES`;
- `tools/pack.py`: where to check the eyes and the chin, `EYES`, `CHIN`, and the volume of the head, `volume()`.

It is hard to change them blindly. Look at `faces.py` after every change.
