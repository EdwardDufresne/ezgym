"""GET /tm-proposals and POST /tm-proposals/{id}/decision."""
import sqlite3
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path
from fastapi.responses import JSONResponse

from ..db import get_conn
from ..deps import get_now, get_program
from ..program.config_types import ProgramConfig
from ..schemas import DecisionIn
from ..services.proposals import decide_proposal, list_proposals

router = APIRouter()
MAX_ROW_ID = 2**63 - 1      # SQLite INTEGER: a larger path id would raise OverflowError in the driver


@router.get("/tm-proposals")
def get_proposals(status: Literal["pending", "accepted", "held", "superseded", "all"] = "pending",
                  conn: sqlite3.Connection = Depends(get_conn)):
    """Proposals ordered by id; pending by default."""
    return {"proposals": list_proposals(conn, status)}


@router.post("/tm-proposals/{proposal_id}/decision")
def post_decision(proposal_id: Annotated[int, Path(ge=1, le=MAX_ROW_ID)], data: DecisionIn, conn: sqlite3.Connection = Depends(get_conn),
                  program: ProgramConfig = Depends(get_program), now: datetime = Depends(get_now)):
    """Accept or Hold a proposal, idempotent by client_uuid."""
    outcome = decide_proposal(conn, program, proposal_id, data, now=now)
    return JSONResponse(outcome.body, status_code=outcome.status_code)
