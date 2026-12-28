from fastapi import APIRouter, Depends, HTTPException, UploadFile, status

from app import analytics
from app.api.deps import CurrentUserId, DbSession, UserTz, require_write_access
from app.schemas.spreadsheet_import import (
    ImportCommitRequest,
    ImportCommitResponse,
    ImportPreviewResponse,
    ImportRemapRequest,
)
from app.services import spreadsheet_import as import_service

router = APIRouter(prefix="/connections/import", tags=["connections"], dependencies=[Depends(require_write_access)])


@router.post("/preview", response_model=ImportPreviewResponse)
def preview_import(
    file: UploadFile,
    db: DbSession,
    user_id: CurrentUserId,
) -> ImportPreviewResponse:
    # Read one byte past the limit so an oversized file is detected without
    # loading all of it.
    content = file.file.read(import_service.MAX_IMPORT_BYTES + 1)
    try:
        return import_service.preview_file(db, user_id, file.filename or "", content)
    except import_service.ImportFileError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/remap", response_model=ImportPreviewResponse)
def remap_import(
    payload: ImportRemapRequest,
    db: DbSession,
    user_id: CurrentUserId,
) -> ImportPreviewResponse:
    if len(payload.mapping) != len(payload.headers) or len(payload.cells) != len(payload.row_numbers):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Mapping must have one entry per header, and one row number per row.",
        )
    return import_service.remap(db, user_id, payload.headers, payload.cells, payload.row_numbers, payload.mapping)


@router.post("", response_model=ImportCommitResponse)
def commit_import(
    payload: ImportCommitRequest,
    db: DbSession,
    user_id: CurrentUserId,
    user_tz: UserTz,
) -> ImportCommitResponse:
    result = import_service.commit_import(
        db,
        user_id,
        payload.rows,
        payload.default_date,
        interaction_type=payload.interaction_type,
        followup_months=payload.followup_months,
        user_tz=user_tz,
    )
    analytics.emit(
        "spreadsheet_imported",
        user_id=user_id,
        created=result.created,
        duplicates=result.duplicates,
        failed=result.failed,
    )
    return result
