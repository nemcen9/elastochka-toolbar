"""Ласточка на месте системной анимации в верхней панели Streamlit."""

import base64
from pathlib import Path

import streamlit as st

_DIRECTORY = Path(__file__).resolve().parent
_IMAGE = base64.b64encode((_DIRECTORY / 'elastochka_atlas.webp').read_bytes()).decode('ascii')
_SCRIPT = (_DIRECTORY / 'elastochka_toolbar.js').read_text(encoding='utf-8')
_COMPONENT = st.components.v2.component(
    'elastochka_toolbar',
    html='<span hidden></span>',
    js=f'const ATLAS_URL = "data:image/webp;base64,{_IMAGE}";\n{_SCRIPT}',
)


def install_toolbar_loader() -> None:
    """Вызвать один раз за проход в общей точке входа приложения."""
    st.html('''
        <style>
            .st-key-elastochka-toolbar { display: none; }
            [data-testid="stHeader"] [data-testid="stStatusWidgetRunningIcon"]
                > svg[data-elastochka-hidden] { visibility: hidden; }
        </style>
    ''')
    with st.container(key='elastochka-toolbar'):
        _COMPONENT(key='elastochka-toolbar-hook')
