import hashlib
import hmac
import json
import os
import sqlite3
from datetime import datetime
from fastapi import Body, FastAPI, File, Request, UploadFile
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.middleware.sessions import SessionMiddleware

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "database.db")

app = FastAPI()
app.add_middleware(SessionMiddleware, secret_key=os.environ.get("SESSION_SECRET", "hand-font-dev-secret-key"))
app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


with get_db() as conn:
    conn.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL)")
    conn.execute("CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', content_json TEXT NOT NULL, updated_at TEXT NOT NULL)")
    conn.execute("CREATE TABLE IF NOT EXISTS templates (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, content_json TEXT NOT NULL)")


def hash_password(password: str) -> str:
    salt = os.urandom(16).hex()
    hashed = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 100000).hex()
    return f"{salt}:{hashed}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = stored_hash.split(":")
    if len(parts) != 2:
        return False
    hashed = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(parts[0]), 100000).hex()
    return hmac.compare_digest(hashed, parts[1])


def current_user(request: Request):
    uid = request.session.get("user_id")
    uname = request.session.get("username")
    return {"id": uid, "username": uname} if uid and uname else None


def to_json_str(content, title="", subject=""):
    if content is None:
        return json.dumps({"title": title, "subject": subject, "page": {"width": 210, "height": 297, "unit": "mm"}, "blocks": []}, ensure_ascii=False)
    if isinstance(content, str):
        parsed = json.loads(content)
        if not isinstance(parsed, dict):
            raise ValueError
        return json.dumps(parsed, ensure_ascii=False)
    if isinstance(content, dict):
        return json.dumps(content, ensure_ascii=False)
    raise ValueError


def err(msg: str, code: int):
    return JSONResponse({"detail": msg}, status_code=code)


@app.get("/")
def index_page(request: Request):
    return templates.TemplateResponse(request, "index.html", {"user": current_user(request)})


@app.get("/login")
def login_page(request: Request):
    if current_user(request):
        return RedirectResponse("/notes", status_code=302)
    return templates.TemplateResponse(request, "login.html", {"user": None})


@app.get("/register")
def register_page(request: Request):
    if current_user(request):
        return RedirectResponse("/notes", status_code=302)
    return templates.TemplateResponse(request, "register.html", {"user": None})


@app.get("/notes")
def notes_page(request: Request):
    user = current_user(request)
    if not user:
        return RedirectResponse("/login", status_code=302)
    return templates.TemplateResponse(request, "notes.html", {"user": user})


@app.get("/editor/{note_id}")
def editor_page(request: Request, note_id: int):
    user = current_user(request)
    if not user:
        return RedirectResponse("/login", status_code=302)
    return templates.TemplateResponse(request, "editor.html", {"user": user, "note_id": note_id})


@app.post("/api/register")
def api_register(body: dict = Body(...)):
    username = str(body.get("username", "")).strip()
    password = str(body.get("password", ""))
    if len(username) < 2 or len(password) < 4:
        return err("아이디는 2자 이상, 비밀번호는 4자 이상이어야 합니다.", 400)
    with get_db() as conn:
        if conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone():
            return err("이미 존재하는 아이디입니다.", 409)
        cur = conn.execute("INSERT INTO users (username, password_hash) VALUES (?, ?)", (username, hash_password(password)))
        return JSONResponse({"message": "회원가입 완료", "id": cur.lastrowid, "username": username}, status_code=201)


@app.post("/api/login")
def api_login(request: Request, body: dict = Body(...)):
    username = str(body.get("username", "")).strip()
    password = str(body.get("password", ""))
    with get_db() as conn:
        user = conn.execute("SELECT id, username, password_hash FROM users WHERE username = ?", (username,)).fetchone()
    if not user or not verify_password(password, user["password_hash"]):
        return err("아이디 또는 비밀번호가 올바르지 않습니다.", 401)
    request.session["user_id"] = user["id"]
    request.session["username"] = user["username"]
    return {"message": "로그인 성공", "id": user["id"], "username": user["username"]}


@app.post("/api/logout")
def api_logout(request: Request):
    request.session.clear()
    return {"message": "로그아웃되었습니다."}


@app.get("/api/me")
def api_me(request: Request):
    user = current_user(request)
    return user if user else err("로그인이 필요합니다.", 401)


@app.get("/api/notes")
def api_list_notes(request: Request):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    with get_db() as conn:
        rows = conn.execute("SELECT id, title, subject, updated_at FROM notes WHERE user_id = ? ORDER BY updated_at DESC, id DESC", (user["id"],)).fetchall()
    return {"notes": [dict(r) for r in rows]}


@app.post("/api/notes")
def api_create_note(request: Request, body: dict = Body(...)):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    title = str(body.get("title", "")).strip() or "새 노트"
    subject = str(body.get("subject", "")).strip()
    try:
        content_json = to_json_str(body.get("content"), title, subject)
    except Exception:
        return err("유효한 JSON 데이터가 아닙니다.", 400)
    updated_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with get_db() as conn:
        cur = conn.execute("INSERT INTO notes (user_id, title, subject, content_json, updated_at) VALUES (?, ?, ?, ?, ?)", (user["id"], title, subject, content_json, updated_at))
        return JSONResponse({"id": cur.lastrowid, "title": title, "subject": subject, "content": json.loads(content_json), "updated_at": updated_at}, status_code=201)


@app.get("/api/notes/{note_id}")
def api_get_note(request: Request, note_id: int):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    with get_db() as conn:
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
    if not row:
        return err("노트를 찾을 수 없습니다.", 404)
    if row["user_id"] != user["id"]:
        return err("접근 권한이 없습니다.", 403)
    return {"id": row["id"], "title": row["title"], "subject": row["subject"], "content": json.loads(row["content_json"]), "updated_at": row["updated_at"]}


@app.put("/api/notes/{note_id}")
def api_update_note(request: Request, note_id: int, body: dict = Body(...)):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    with get_db() as conn:
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            return err("노트를 찾을 수 없습니다.", 404)
        if row["user_id"] != user["id"]:
            return err("접근 권한이 없습니다.", 403)
        title = str(body.get("title", row["title"])).strip() or row["title"]
        subject = str(body.get("subject", row["subject"])).strip()
        try:
            content_json = to_json_str(body["content"], title, subject) if "content" in body else row["content_json"]
        except Exception:
            return err("유효한 JSON 데이터가 아닙니다.", 400)
        updated_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        conn.execute("UPDATE notes SET title = ?, subject = ?, content_json = ?, updated_at = ? WHERE id = ? AND user_id = ?", (title, subject, content_json, updated_at, note_id, user["id"]))
    return {"id": note_id, "title": title, "subject": subject, "content": json.loads(content_json), "updated_at": updated_at}


@app.delete("/api/notes/{note_id}")
def api_delete_note(request: Request, note_id: int):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    with get_db() as conn:
        row = conn.execute("SELECT user_id FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            return err("노트를 찾을 수 없습니다.", 404)
        if row["user_id"] != user["id"]:
            return err("접근 권한이 없습니다.", 403)
        conn.execute("DELETE FROM notes WHERE id = ? AND user_id = ?", (note_id, user["id"]))
    return {"message": "노트가 삭제되었습니다."}


@app.get("/api/templates")
def api_list_templates(request: Request):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    with get_db() as conn:
        rows = conn.execute("SELECT id, name FROM templates WHERE user_id = ? ORDER BY id DESC", (user["id"],)).fetchall()
    return {"templates": [dict(r) for r in rows]}


@app.post("/api/templates")
def api_create_template(request: Request, body: dict = Body(...)):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    name = str(body.get("name", "")).strip()
    if not name:
        return err("템플릿 이름을 입력해주세요.", 400)
    try:
        content_json = to_json_str(body.get("content"), name)
    except Exception:
        return err("유효한 JSON 데이터가 아닙니다.", 400)
    with get_db() as conn:
        cur = conn.execute("INSERT INTO templates (user_id, name, content_json) VALUES (?, ?, ?)", (user["id"], name, content_json))
        return JSONResponse({"id": cur.lastrowid, "name": name, "content": json.loads(content_json)}, status_code=201)


@app.get("/api/templates/{template_id}")
def api_get_template(request: Request, template_id: int):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    with get_db() as conn:
        row = conn.execute("SELECT * FROM templates WHERE id = ?", (template_id,)).fetchone()
    if not row:
        return err("템플릿을 찾을 수 없습니다.", 404)
    if row["user_id"] != user["id"]:
        return err("접근 권한이 없습니다.", 403)
    return {"id": row["id"], "name": row["name"], "content": json.loads(row["content_json"])}


@app.put("/api/templates/{template_id}")
def api_update_template(request: Request, template_id: int, body: dict = Body(...)):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    with get_db() as conn:
        row = conn.execute("SELECT * FROM templates WHERE id = ?", (template_id,)).fetchone()
        if not row:
            return err("템플릿을 찾을 수 없습니다.", 404)
        if row["user_id"] != user["id"]:
            return err("접근 권한이 없습니다.", 403)
        name = str(body.get("name", row["name"])).strip() or row["name"]
        try:
            content_json = to_json_str(body["content"], name) if "content" in body else row["content_json"]
        except Exception:
            return err("유효한 JSON 데이터가 아닙니다.", 400)
        conn.execute("UPDATE templates SET name = ?, content_json = ? WHERE id = ? AND user_id = ?", (name, content_json, template_id, user["id"]))
    return {"id": template_id, "name": name, "content": json.loads(content_json)}


@app.delete("/api/templates/{template_id}")
def api_delete_template(request: Request, template_id: int):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    with get_db() as conn:
        row = conn.execute("SELECT user_id FROM templates WHERE id = ?", (template_id,)).fetchone()
        if not row:
            return err("템플릿을 찾을 수 없습니다.", 404)
        if row["user_id"] != user["id"]:
            return err("접근 권한이 없습니다.", 403)
        conn.execute("DELETE FROM templates WHERE id = ? AND user_id = ?", (template_id, user["id"]))
    return {"message": "템플릿이 삭제되었습니다."}


yolo_model = None
ocr_model = None
math_model = None
math_processor = None


def get_ai_models():
    global yolo_model, ocr_model
    os.environ["PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK"] = "True"
    from ultralytics import YOLO
    from paddleocr import PaddleOCR

    if yolo_model is None:
        model_path = os.path.join(os.path.dirname(BASE_DIR), "best.pt")
        yolo_model = YOLO(model_path)
    if ocr_model is None:
        ocr_model = PaddleOCR(
            lang="korean",
            enable_mkldnn=False,
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
        )
    return yolo_model, ocr_model


def get_math_model():
    global math_model, math_processor
    if math_model is not None and math_processor is not None:
        return math_model, math_processor
    root = os.path.dirname(BASE_DIR)
    model_dir = os.path.join(root, "unimernet_base")
    weight_path = os.path.join(model_dir, "pytorch_model.pth")
    if not os.path.exists(weight_path):
        model_dir = os.path.join(root, "unimernet_tiny")
        weight_path = os.path.join(model_dir, "unimernet_tiny.pth")
    if not os.path.exists(weight_path):
        return None, None
    from omegaconf import OmegaConf
    from unimernet.models.unimernet.unimernet import UniMERModel
    from unimernet.processors import load_processor

    cfg = OmegaConf.create(
        {
            "arch": "unimernet",
            "model_name": "unimernet",
            "model_config": {"model_name": model_dir, "max_seq_len": 384},
            "tokenizer_name": "nougat",
            "tokenizer_config": {"path": model_dir},
            "load_pretrained": True,
            "pretrained": weight_path,
        }
    )
    math_model = UniMERModel.from_config(cfg)
    math_model.eval()
    math_processor = load_processor("formula_image_eval", OmegaConf.create({"image_size": [192, 672]}))
    return math_model, math_processor


def boxes_overlap(box_a, box_b):
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    if ix2 <= ix1 or iy2 <= iy1:
        return False
    inter = (ix2 - ix1) * (iy2 - iy1)
    area_a = max(1, (ax2 - ax1) * (ay2 - ay1))
    area_b = max(1, (bx2 - bx1) * (by2 - by1))
    return (inter / min(area_a, area_b)) > 0.15


def read_math_latex(crop_img):
    model, proc = get_math_model()
    if model is None or proc is None or crop_img.size == 0:
        return ""
    import cv2
    from PIL import Image

    rgb = cv2.cvtColor(crop_img, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(rgb)
    tensor = proc(pil_img).unsqueeze(0)
    out = model.generate({"image": tensor})
    preds = out.get("pred_str", [])
    return str(preds[0]).strip() if preds else ""


def read_ocr_text(ocr, crop_img):
    result = ocr.predict(crop_img)
    texts = []
    for item in result:
        for t in item.get("rec_texts", []):
            if str(t).strip():
                texts.append(str(t).strip())
    return " ".join(texts)


@app.post("/api/analyze")
async def api_analyze_image(request: Request, file: UploadFile = File(...)):
    user = current_user(request)
    if not user:
        return err("로그인이 필요합니다.", 401)
    try:
        import cv2
        import numpy as np

        yolo, ocr = get_ai_models()
    except Exception:
        return err("이 서버에는 AI 모델이 설치되어 있지 않습니다.", 503)

    raw = await file.read()
    arr = np.frombuffer(raw, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        return err("이미지 파일을 읽을 수 없습니다.", 400)

    if float(np.mean(img)) < 127.0:
        img = cv2.bitwise_not(img)

    h, w = img.shape[:2]
    scale = 1.0
    if max(h, w) > 1800:
        scale = 1800.0 / max(h, w)
        img = cv2.resize(img, (int(w * scale), int(h * scale)))
    sh, sw = img.shape[:2]
    y_denom = max(sh, int(sw * 0.75))
    pad = 50
    padded = cv2.copyMakeBorder(img, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=(255, 255, 255))

    blocks = []
    ocr_boxes = []
    raw_text_items = []
    ts = int(datetime.now().timestamp())

    ocr_results = ocr.predict(padded, text_det_thresh=0.2, text_det_box_thresh=0.3)
    for item in ocr_results:
        texts = item.get("rec_texts", [])
        boxes = item.get("rec_boxes", [])
        scores = item.get("rec_scores", [])
        for i, text in enumerate(texts):
            content = str(text).strip()
            if not content or i >= len(boxes):
                continue
            score = float(scores[i]) if i < len(scores) else 0.0
            x1, y1, x2, y2 = [int(v) - pad for v in boxes[i]]
            x1, y1 = max(0, x1), max(0, y1)
            x2, y2 = min(sw, x2), min(sh, y2)
            ocr_boxes.append((x1, y1, x2, y2))
            has_korean = any("가" <= ch <= "힣" for ch in content)
            is_math = (not has_korean) and any(ch in content for ch in ["=", "^", "\\", "/", "+"])
            if is_math:
                px1, py1 = max(0, x1 - 6), max(0, y1 - 6)
                px2, py2 = min(sw, x2 + 6), min(sh, y2 + 6)
                try:
                    latex = read_math_latex(img[py1:py2, px1:px2])
                    if latex:
                        content = latex
                except Exception:
                    pass
                blocks.append(
                    {
                        "id": f"ocr_{len(blocks)}_{ts}",
                        "type": "math",
                        "content": content,
                        "confidence": round(score, 2),
                        "x": round(min(0.88, x1 / sw), 3),
                        "y": round(min(0.92, y1 / y_denom), 3),
                        "width": round(max(0.08, (x2 - x1) / sw), 3),
                        "height": round(max(0.05, (y2 - y1) / y_denom), 3),
                        "zIndex": len(blocks) + 1,
                    }
                )
            else:
                raw_text_items.append(
                    {
                        "x1": x1,
                        "y1": y1,
                        "x2": x2,
                        "y2": y2,
                        "content": content,
                        "score": score,
                    }
                )

    raw_text_items.sort(key=lambda b: ((b["y1"] + b["y2"]) / 2, b["x1"]))
    lines = []
    for item in raw_text_items:
        cy = (item["y1"] + item["y2"]) / 2
        ih = max(1, item["y2"] - item["y1"])
        placed = False
        for line in lines:
            lcy = sum((x["y1"] + x["y2"]) / 2 for x in line) / len(line)
            lh = sum(max(1, x["y2"] - x["y1"]) for x in line) / len(line)
            if abs(cy - lcy) <= max(min(ih, lh) * 0.65, 16):
                line.append(item)
                placed = True
                break
        if not placed:
            lines.append([item])

    for line in lines:
        line.sort(key=lambda b: b["x1"])
        merged = [line[0]]
        for item in line[1:]:
            prev = merged[-1]
            lh = max(prev["y2"] - prev["y1"], item["y2"] - item["y1"], 1)
            gap = item["x1"] - prev["x2"]
            if gap <= max(lh * 1.8, sw * 0.08):
                prev["x1"] = min(prev["x1"], item["x1"])
                prev["y1"] = min(prev["y1"], item["y1"])
                prev["x2"] = max(prev["x2"], item["x2"])
                prev["y2"] = max(prev["y2"], item["y2"])
                prev["content"] = prev["content"] + " " + item["content"]
                prev["score"] = min(prev["score"], item["score"])
            else:
                merged.append(item)
        for m in merged:
            blocks.append(
                {
                    "id": f"ocr_{len(blocks)}_{ts}",
                    "type": "text",
                    "content": m["content"],
                    "confidence": round(m["score"], 2),
                    "x": round(min(0.88, m["x1"] / sw), 3),
                    "y": round(min(0.92, m["y1"] / y_denom), 3),
                    "width": round(max(0.08, (m["x2"] - m["x1"]) / sw), 3),
                    "height": round(max(0.05, (m["y2"] - m["y1"]) / y_denom), 3),
                    "zIndex": len(blocks) + 1,
                }
            )

    yolo_results = yolo.predict(img, verbose=False)
    if yolo_results and len(yolo_results[0].boxes) > 0:
        for box in yolo_results[0].boxes:
            cls_id = int(box.cls[0])
            cls_name = yolo.names.get(cls_id, "")
            conf = float(box.conf[0])
            x1, y1, x2, y2 = [int(v) for v in box.xyxy[0].tolist()]
            x1, y1 = max(0, x1), max(0, y1)
            x2, y2 = min(sw, x2), min(sh, y2)
            if cls_name == "도형":
                blocks.append(
                    {
                        "id": f"shape_{len(blocks)}_{ts}",
                        "type": "image",
                        "content": "도형",
                        "confidence": round(conf, 2),
                        "x": round(min(0.88, x1 / sw), 3),
                        "y": round(min(0.92, y1 / y_denom), 3),
                        "width": round(max(0.08, (x2 - x1) / sw), 3),
                        "height": round(max(0.05, (y2 - y1) / y_denom), 3),
                        "zIndex": len(blocks) + 1,
                    }
                )
            elif cls_name == "수식/텍스트":
                if any(boxes_overlap((x1, y1, x2, y2), ob) for ob in ocr_boxes):
                    continue
                px1, py1 = max(0, x1 - 6), max(0, y1 - 6)
                px2, py2 = min(sw, x2 + 6), min(sh, y2 + 6)
                try:
                    latex = read_math_latex(img[py1:py2, px1:px2])
                except Exception:
                    latex = ""
                if latex:
                    blocks.append(
                        {
                            "id": f"yolo_math_{len(blocks)}_{ts}",
                            "type": "math",
                            "content": latex,
                            "confidence": round(conf, 2),
                            "x": round(min(0.88, x1 / sw), 3),
                            "y": round(min(0.92, y1 / y_denom), 3),
                            "width": round(max(0.08, (x2 - x1) / sw), 3),
                            "height": round(max(0.05, (y2 - y1) / y_denom), 3),
                            "zIndex": len(blocks) + 1,
                        }
                    )

    return {"blocks": blocks}
