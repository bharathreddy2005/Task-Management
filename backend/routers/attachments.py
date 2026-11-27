"""Conversation-scoped uploads and authenticated downloads."""
import io
import mimetypes
import uuid
import zipfile
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Request
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from config import settings
from database import get_db
from auth import get_current_active_employee, get_current_employee
import models

router = APIRouter(prefix="/api/attachments", tags=["attachments"])
UPLOAD_DIR = Path(settings.UPLOAD_DIR)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
ALLOWED_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                 ".gif": "image/gif", ".webp": "image/webp", ".pdf": "application/pdf",
                 ".txt": "text/plain", ".csv": "text/csv", ".json": "application/json",
                 ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                 ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}


async def assert_member(db, conversation_id, employee_id):
    member = (await db.execute(select(models.ConversationMember.id).where(
        models.ConversationMember.conversation_id == conversation_id,
        models.ConversationMember.employee_id == employee_id))).first()
    if not member:
        raise HTTPException(status_code=403, detail="Conversation membership required")


def validate_content(ext, content):
    valid = False
    if ext == ".png": valid = content.startswith(b"\x89PNG\r\n\x1a\n")
    elif ext in (".jpg", ".jpeg"): valid = content.startswith(b"\xff\xd8\xff")
    elif ext == ".gif": valid = content.startswith((b"GIF87a", b"GIF89a"))
    elif ext == ".webp": valid = content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    elif ext == ".pdf": valid = content.startswith(b"%PDF-")
    elif ext in (".docx", ".xlsx"):
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                names = archive.namelist()
                valid = "[Content_Types].xml" in names and ("word/document.xml" if ext == ".docx" else "xl/workbook.xml") in names
                valid = valid and not any("vbaproject" in n.lower() for n in names)
        except zipfile.BadZipFile:
            pass
    else:
        try:
            content.decode("utf-8")
            valid = b"\x00" not in content
            if ext == ".json":
                import json
                json.loads(content)
        except (UnicodeDecodeError, ValueError):
            pass
    if not valid:
        raise HTTPException(status_code=400, detail="File content does not match the permitted file type")


@router.post("/upload")
async def upload_file(file: UploadFile = File(...), conversation_id: int = Form(...),
                      db: AsyncSession = Depends(get_db),
                      current: models.Employee = Depends(get_current_active_employee)):
    await assert_member(db, conversation_id, current.id)
    original_name = Path(file.filename or "upload").name
    ext = Path(original_name).suffix.lower()
    if ext not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Unsupported file type")
    content = await file.read(settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024 + 1)
    if len(content) > settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File is too large")
    if not content:
        raise HTTPException(status_code=400, detail="Empty files are not permitted")
    validate_content(ext, content)
    filename = f"{uuid.uuid4().hex}{ext}"
    dest = UPLOAD_DIR / filename
    dest.write_bytes(content)
    db.add(models.Attachment(filename=filename, owner_id=current.id, conversation_id=conversation_id,
                             original_name=original_name, content_type=ALLOWED_TYPES[ext]))
    try:
        await db.commit()
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    return {"url": f"/api/attachments/{filename}", "filename": original_name,
            "content_type": ALLOWED_TYPES[ext], "size_bytes": len(content)}


async def attachment_user(request: Request, db: AsyncSession = Depends(get_db)):
    authorization = request.headers.get("authorization", "")
    token = authorization[7:] if authorization.lower().startswith("bearer ") else request.cookies.get("attachment_session")
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required")
    return await get_current_employee(token=token, db=db)


@router.get("/{filename}")
async def serve_file(filename: str, db: AsyncSession = Depends(get_db),
                     current: models.Employee = Depends(attachment_user)):
    if Path(filename).name != filename:
        raise HTTPException(status_code=404, detail="File not found")
    attachment = await db.get(models.Attachment, filename)
    if attachment:
        await assert_member(db, attachment.conversation_id, current.id)
        name, media_type = attachment.original_name, attachment.content_type
    else:
        linked = (await db.execute(select(models.Message).join(models.ConversationMember,
            models.Message.conversation_id == models.ConversationMember.conversation_id).where(
            models.ConversationMember.employee_id == current.id,
            models.Message.attachment_url.in_([f"/api/attachments/{filename}", f"/uploads/{filename}"]),
            models.Message.is_deleted == False))).scalars().first()
        if not linked:
            raise HTTPException(status_code=404, detail="File not found")
        name, media_type = linked.attachment_name or filename, mimetypes.guess_type(filename)[0]
    path = UPLOAD_DIR / filename
    if not path.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    safe_image = media_type in ("image/png", "image/jpeg", "image/gif", "image/webp")
    return FileResponse(path, media_type=media_type or "application/octet-stream", filename=name,
                        content_disposition_type="inline" if safe_image else "attachment",
                        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})
