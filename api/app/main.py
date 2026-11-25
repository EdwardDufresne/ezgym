"""FastAPI application factory (chunk 3).

Skeleton only: create_app() returns an app with no routes yet. Chunk 3 loads the program config once
in a lifespan handler (app.state.program), initialises the database, and includes the routers from
app.routes under the /api/v2 prefix. See docs/plan-sprint1.md section 6.
"""
from fastapi import FastAPI


def create_app() -> FastAPI:
    return FastAPI(title="ezgym", version="2.0.0")


app = create_app()
