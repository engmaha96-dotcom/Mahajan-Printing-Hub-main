#!/usr/bin/env python3
"""Fix mahajan_header_logo.png - remove solid white background properly"""

from PIL import Image, ImageFilter
import numpy as np

# ============================================================
# Step 1: Load in RGB (discard alpha) and upscale
# ============================================================
original = Image.open("static/images/mahajan it printing hub.PNG").convert("RGB")
upscaled = original.resize((original.width*4, original.height*4), Image.Resampling.LANCZOS)
rgb_arr = np.array(upscaled)  # shape (H, W, 3) - all values from the source PNG

h, w = rgb_arr.shape[:2]
print(f"Upscaled RGB shape: {h}x{w}x3")
print(f"Sample pixel (0,0): {rgb_arr[0,0]}")  # Should be (255,255,255) white background
print(f"Sample pixel inside letters: {rgb_arr[h//4, w//4]}")

# ============================================================
# Step 2: Compute distance from pure white and create alpha mask
# ============================================================
# Pure white is (255, 255, 255). Compute how far each pixel is from white.
# dist_from_white = 255.0 - min(R, G, B) per pixel
# White pixels: min=255, dist=0
# Black pixels: min=0, dist=255
# Letters (dark): min<255, dist>0
dist_from_white = 255.0 - np.min(rgb_arr, axis=2)
print(f"\ndist_from_white - min={dist_from_white.min()}, max={dist_from_white.max()}")
print(f"dist_from_white < 22 count (white bg): {(dist_from_white < 22).sum()}")
print(f"dist_from_white >= 22 count (letters): {(dist_from_white >= 22).sum()}")

# Create alpha mask:
# - White background (dist_from_white < 22) → alpha = 0 (fully transparent)
# - Letter pixels (dist_from_white >= 22) → alpha ramps to 255
# Formula: alpha = np.clip((dist_from_white - 22.0) * 2.8, 0, 255).astype(np.uint8)
alpha_float = (dist_from_white - 22.0) * 2.8
alpha = np.clip(alpha_float, 0, 255).astype(np.uint8)
print(f"\nAlpha before blur - min={alpha.min()}, max={alpha.max()}")
print(f"Alpha = 0 count (transparent bg): {(alpha==0).sum()}")
print(f"Alpha = 255 count (opaque letters): {(alpha==255).sum()}")

# Smooth ONLY alpha slightly with GaussianBlur(radius=0.5) so edges are razor-sharp with zero dots
alpha_pil = Image.fromarray(alpha, mode='L')
alpha_blurred = alpha_pil.filter(ImageFilter.GaussianBlur(radius=0.5))
alpha = np.array(alpha_blurred)
print(f"Alpha after blur - min={alpha.min()}, max={alpha.max()}")
print(f"Alpha = 0 count (transparent bg): {(alpha==0).sum()}")
print(f"Alpha = 255 count (opaque letters): {(alpha==255).sum()}")

# ============================================================
# Step 3: Build RGB array - paint colors only where appropriate
# ============================================================
# Start with a white base (we'll paint over it)
rgb_arr_new = np.full((h, w, 3), 255, dtype=np.uint8)  # white base

# Gold Crown (y < 28% and x < 32%): Keep bright golden yellow (250, 204, 21)
# But only where there are letters (alpha will make bg transparent)
gold_crown_mask = (np.arange(h)[:, None] < int(h * 0.28)) & (np.arange(w)[None, :] < int(w * 0.32))
# Apply gold only where alpha > 0 (has letter content)
rgb_arr_new[gold_crown_mask & (alpha > 0)] = [250, 204, 21]  # #FACC15 / golden yellow

print(f"Gold crown mask: {gold_crown_mask.sum()} pixels, applied where alpha>0")

# Upper "Mahajan" Row (y < 63%, excluding crown)
# Smooth horizontal rainbow gradient across x (0% to 100%):
# #FF1744 (M) → #F50057 (ah) → #A855F7 (a) → #2563EB (j) → #38BDF8 (a) → #00A8B5 (n)
ut = int(h * 0.63)  # y < 63% = upper row

for i in range(ut):
    for j in range(w):
        # Skip gold crown area
        is_gold_crown = (j < int(w * 0.32)) and (i < int(h * 0.28))
        if is_gold_crown:
            continue

        # Horizontal position in gradient (0 at left, 1 at right)
        pos = j / max(1, w - 1)

        if pos <= 0.28:
            # Phase 1: #FF1744 (#FF1744 = rgb(255,23,68)) at 0% → #F50057 (#F50057 = rgb(245,0,87)) at 28%
            t = pos / 0.28
            r = int(255 + (245-255) * t)   # 255->245
            g = int(23 + (0-23) * t)       # 23->0
            b = int(68 + (87-68) * t)      # 68->87
            rgb_arr_new[i, j] = [r, g, b]
        elif pos <= 0.52:
            # Phase 2: #F50057 at 28% → #A855F7 (#A855F7 = rgb(168,85,247)) at 52%
            t = (pos - 0.28) / 0.24
            r = int(245 + (168-245) * t)   # 245->168
            g = int(0 + (85-0) * t)        # 0->85
            b = int(87 + (247-87) * t)     # 87->247
            rgb_arr_new[i, j] = [r, g, b]
        elif pos <= 0.75:
            # Phase 3: #A855F7 at 52% → #2563EB (#2563EB = rgb(37,99,235)) at 75%
            t = (pos - 0.52) / 0.23
            r = int(168 + (37-168) * t)    # 168->37
            g = int(85 + (99-85) * t)      # 85->99
            b = int(247 + (235-247) * t)   # 247->235
            rgb_arr_new[i, j] = [r, g, b]
        else:
            # Phase 4: #2563EB at 75% → #38BDF8 → #00A8B5
            # #2563EB = rgb(37,99,235), #38BDF8 = rgb(56,189,248), #00A8B5 = rgb(0,168,181)
            t = (pos - 0.75) / 0.25  # from 75% to 100%
            # Interpolate from #2563EB toward #00A8B5
            r = int(37 + (0-37) * t)       # 37->0
            g = int(99 + (168-99) * t)     # 99->168
            b = int(235 + (181-235) * t)   # 235->181
            rgb_arr_new[i, j] = [r, g, b]

print(f"Mahajan gradient: y < {ut} pixels, 4 phases applied where alpha>0")

# Lower "IT PRINTING HUB" & Divider Lines (y >= 63%): Pure white (255, 255, 255)
# But ONLY where alpha > 0 (has content). Where alpha == 0, keep white base but it'll be transparent.
lower_mask = (np.arange(h)[:, None] >= int(h * 0.63)) & (alpha > 0)
rgb_arr_new[lower_mask] = [255, 255, 255]  # pure white where there are divider lines/text

print(f"Lower area (y >= {int(h*0.63)}): white where alpha>0")

# ============================================================
# Step 4: Stack rgb_arr and alpha into RGBA, verify, crop, save
# ============================================================
# np.dstack([rgb_arr_new, alpha]) - attach alpha at the very end
rgba_result = np.dstack([rgb_arr_new, alpha])

# Convert to PIL Image
result = Image.fromarray(rgba_result, mode='RGBA')

# ============================================================
# Step 5: Verify corner pixel [0,0,3] == 0 (transparent!)
# ============================================================
corner_rgba = result.getpixel((0, 0))
print(f"\nCorner pixel [0,0] RGBA: {corner_rgba}")
print(f"R channel: {corner_rgba[0]}, G channel: {corner_rgba[1]}, B channel: {corner_rgba[2]}, A channel: {corner_rgba[3]}")
assert corner_rgba[3] == 0, f"Corner alpha should be 0 (transparent), got {corner_rgba[3]}"
print("✓ Corner pixel is transparent (alpha=0) as required!")

# ============================================================
# Step 6: Crop empty margins with getbbox() and save
# ============================================================
bbox = result.getbbox()
print(f"\nCropping bbox: {bbox}")

if bbox:
    cropped = result.crop(bbox)
    cropped.save("static/images/mahajan_header_logo.png", format='PNG')
    print(f"Saved cropped image, size: {cropped.size}")
else:
    result.save("static/images/mahajan_header_logo.png", format='PNG')
    print("Saved full image (no bbox found)")

# ============================================================
# Step 7: Verify final result
# ============================================================
verify = Image.open("static/images/mahajan_header_logo.png")
arr_v = np.array(verify)
h2, w2 = arr_v.shape[:2]
print(f"\nVerified: size={verify.size}, mode={verify.mode}")

alpha_v = arr_v[:,:,3]
print(f"\nAlpha: min={alpha_v.min()}, max={alpha_v.max()}")
print(f"Transparent pixels (alpha=0): {(alpha_v==0).sum()}")
print(f"Opaque pixels (alpha>0): {(alpha_v>0).sum()}")

# Check corner is transparent
corner_check = arr_v[0, 0]
print(f"\nCorner pixel [0,0] after crop: RGBA={corner_check}")
print(f"Corner alpha == 0: {corner_check[3] == 0}")

print(f"\nColor samples (RGBA):")
sample_y = min(h2//4, h2-1)
sample_x_left = min(w2 // 6, w2-1)
sample_x_mid = min(w2 // 2, w2-1)
sample_x_right = min(5 * w2 // 6, w2-1)

print(f"  Left gradient ({sample_x_left}): {arr_v[sample_y, sample_x_left]}")
print(f"  Middle gradient ({sample_x_mid}): {arr_v[sample_y, sample_x_mid]}")
print(f"  Right gradient ({sample_x_right}): {arr_v[sample_y, sample_x_right]}")
print(f"  Lower area ({w2//2}): {arr_v[3*h2//4, w2//2]}")

print("\nDone! Image saved to static/images/mahajan_header_logo.png")
print("Update static/index.html with printer SVG + img ?v=9")