"""AST-isolated Flask Excel fallback ordering; no server/config/OCC startup."""
import ast
import base64
from datetime import datetime
import hashlib
import io
from pathlib import Path
import re
import unittest

from openpyxl import Workbook, load_workbook
from openpyxl.drawing.image import Image
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.workbook.views import BookView


ROOT = Path(__file__).resolve().parents[1]
FUNCTIONS = {
    '_normalize_main_excel_session_id', '_main_excel_session_hash',
    '_format_main_excel_session_sheet_name', '_base36',
    '_unique_openpyxl_main_session_sheet_name', '_unique_openpyxl_sheet_name',
    '_find_openpyxl_sheet_case_insensitive', '_openpyxl_cell_value_without_create',
    '_is_owned_openpyxl_main_session_sheet_name', '_find_openpyxl_main_session_manifests',
    '_validate_openpyxl_main_session_manifest', '_ensure_openpyxl_main_session_manifest',
    '_is_blank_openpyxl_default_sheet', '_move_new_openpyxl_sheet_first',
    '_resolve_openpyxl_main_session_sheet',
    '_InvalidMainExcelSessionError', '_MainExcelSessionManifestConflictError',
}
CONSTANTS = {
    '_MAIN_EXCEL_SESSION_ID_PATTERN', '_MAIN_EXCEL_SESSION_MANIFEST_MARKER',
    '_MAIN_EXCEL_SESSION_MANIFEST_BASE_NAME', '_MISSING_MAIN_EXCEL_SESSION',
}
tree = ast.parse((ROOT / 'server.py').read_text(encoding='utf-8-sig'))
selected = [node for node in tree.body if (
    isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in FUNCTIONS
) or (
    isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id in CONSTANTS for target in node.targets)
)]
namespace = {'datetime': datetime, 'hashlib': hashlib, 're': re}
exec(compile(ast.Module(body=selected, type_ignores=[]), str(ROOT / 'server.py'), 'exec'), namespace)
resolve = namespace['_resolve_openpyxl_main_session_sheet']
move_new_first = namespace['_move_new_openpyxl_sheet_first']
SESSION_ONE = '11111111-1111-4111-8111-111111111111'
SESSION_TWO = '22222222-2222-4222-8222-222222222222'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ic8AAAAASUVORK5CYII=')


def roundtrip(workbook):
    output = io.BytesIO()
    workbook.save(output)
    output.seek(0)
    return load_workbook(output)


def view_snapshot(workbook):
    return (
        workbook.sheetnames[:], workbook.active.title,
        [(view.firstSheet, view.activeTab, view.xWindow, view.yWindow) for view in workbook.views],
        {sheet.title: [(view.tabSelected, view.zoomScale, str(view.pane)) for view in sheet.views.sheetView] for sheet in workbook.worksheets},
    )


class PythonExcelSheetOrderTests(unittest.TestCase):
    def history(self, image=False):
        workbook = Workbook()
        old_a = workbook.active
        old_a.title = 'Old A'
        old_a['A1'] = 123.45
        old_a['B1'] = '=A1*2'
        old_a['A1'].number_format = '#,##0.00'
        old_a.freeze_panes = 'A2'
        old_a.sheet_view.zoomScale = 90
        old_a.sheet_view.tabSelected = True
        old_a.print_area = 'A1:B4'
        old_a.print_title_rows = '1:1'
        workbook.defined_names.add(DefinedName('BaseAmount', attr_text="'Old A'!$A$1"))
        old_b = workbook.create_sheet('Old B')
        old_b['A1'] = 'KEEP OLD B'
        old_b['B1'] = 456
        if image:
            old_a.add_image(Image(io.BytesIO(PNG)), 'A3')
        workbook.views = [BookView(firstSheet=1, activeTab=1, xWindow=12, yWindow=34), BookView(firstSheet=1, activeTab=1)]
        workbook.active = old_b
        return workbook

    def assert_front(self, workbook, sheet):
        self.assertEqual(workbook.sheetnames[0], sheet.title)
        self.assertIs(workbook.active, sheet)
        self.assertTrue(all(view.firstSheet == 0 and view.activeTab == 0 for view in workbook.views))
        self.assertTrue(all(view.tabSelected for view in sheet.views.sheetView))
        self.assertTrue(all(not view.tabSelected for old in workbook.worksheets if old is not sheet for view in old.views.sheetView))

    def test_new_session_is_first_and_active_with_old_sheet_content_and_objects_preserved(self):
        workbook = self.history(image=True)
        new, name, repaired = resolve(workbook, SESSION_ONE, datetime(2026, 12, 3, 10, 15))
        self.assertEqual(repaired, 0)
        new.append(['Part', 2, 150])
        self.assert_front(workbook, new)
        self.assertEqual(workbook.sheetnames[1:3], ['Old A', 'Old B'])
        self.assertEqual((workbook.views[0].xWindow, workbook.views[0].yWindow), (12, 34))
        saved = roundtrip(workbook)
        self.assert_front(saved, saved[name])
        old = saved['Old A']
        self.assertEqual((old['A1'].value, old['B1'].value), (123.45, '=A1*2'))
        self.assertEqual(old['A1'].number_format, '#,##0.00')
        self.assertEqual(old.freeze_panes, 'A2')
        self.assertEqual(old.sheet_view.zoomScale, 90)
        self.assertEqual(len(old._images), 1)
        self.assertEqual((old._images[0].anchor._from.col, old._images[0].anchor._from.row), (0, 2))
        self.assertEqual(str(old.print_area), "'Old A'!$A$1:$B$4")
        self.assertEqual(old.print_title_rows, '$1:$1')
        self.assertEqual(saved.defined_names['BaseAmount'].attr_text, "'Old A'!$A$1")
        self.assertEqual(saved['Old B']['A1'].value, 'KEEP OLD B')
        manifests = namespace['_find_openpyxl_main_session_manifests'](saved)
        self.assertEqual(len(manifests), 1)
        self.assertEqual(manifests[0].sheet_state, 'veryHidden')
        self.assertEqual(manifests[0].cell(3, 2).value, name)

    def test_each_new_session_goes_first_but_resuming_existing_session_does_not_reorder_or_focus(self):
        workbook = self.history()
        first, _, _ = resolve(workbook, SESSION_ONE, datetime(2026, 12, 3, 10, 15))
        first.append(['FIRST', 2])
        second, _, _ = resolve(workbook, SESSION_TWO, datetime(2026, 12, 3, 10, 16))
        second.append(['SECOND', 3])
        self.assertEqual(workbook.sheetnames[:4], [second.title, first.title, 'Old A', 'Old B'])
        workbook = roundtrip(workbook)
        workbook.active = workbook['Old B']
        workbook.views[0].activeTab = 3
        workbook.views[0].firstSheet = 1
        before = view_snapshot(workbook)
        restored, name, repaired = resolve(workbook, SESSION_ONE)
        self.assertEqual(name, first.title)
        self.assertEqual(repaired, 0)
        self.assertEqual(view_snapshot(workbook), before)
        restored.append(['APPENDED', 4])
        saved = roundtrip(workbook)
        self.assertEqual(saved.sheetnames[:4], [second.title, first.title, 'Old A', 'Old B'])
        self.assertEqual(saved[first.title]['A2'].value, 'APPENDED')
        self.assertEqual(saved.active.title, 'Old B')

    def test_new_legacy_data_sheet_is_first_but_existing_legacy_data_is_not_moved(self):
        workbook = self.history()
        data, title, _ = resolve(workbook)
        self.assertEqual(title, 'Data')
        data.append(['LEGACY', 1])
        self.assert_front(workbook, data)
        workbook.move_sheet(data, offset=2)
        workbook.active = workbook['Old A']
        workbook.views[0].activeTab = 0
        before = view_snapshot(workbook)
        same, same_name, _ = resolve(workbook)
        self.assertIs(same, data)
        self.assertEqual(same_name, 'Data')
        self.assertEqual(view_snapshot(workbook), before)
        self.assertEqual(roundtrip(workbook)['Data']['A1'].value, 'LEGACY')

    def test_blank_default_can_be_reused_without_extra_sheet_or_visible_manifest(self):
        for session in (None, SESSION_ONE):
            with self.subTest(session=session):
                workbook = Workbook()
                new, _, _ = resolve(workbook) if session is None else resolve(workbook, session)
                self.assert_front(workbook, new)
                visible = [sheet for sheet in workbook.worksheets if sheet.sheet_state == 'visible']
                self.assertEqual(visible, [new])
                saved = roundtrip(workbook)
                self.assertEqual(saved.active.title, new.title)
                if session is not None:
                    self.assertEqual(saved.worksheets[1].sheet_state, 'veryHidden')

    def test_populated_default_sheet_is_preserved_and_new_quote_is_created_in_front(self):
        workbook = Workbook()
        workbook.active['A1'] = 'USER DATA'
        new, _, _ = resolve(workbook, SESSION_ONE)
        self.assert_front(workbook, new)
        self.assertEqual(workbook['Sheet']['A1'].value, 'USER DATA')
        self.assertEqual(workbook.sheetnames[1], 'Sheet')

    def test_ordering_uses_all_tabs_when_a_chart_sheet_precedes_the_new_worksheet(self):
        workbook = self.history()
        chart = workbook.create_chartsheet('Chart reference')
        # A chart-less chartsheet cannot roundtrip; the in-memory order alone
        # verifies that public move_sheet receives the all-tab offset.
        new, _, _ = resolve(workbook, SESSION_ONE)
        self.assert_front(workbook, new)
        self.assertEqual(workbook.sheetnames[1:4], ['Old A', 'Old B', chart.title])

    def test_focus_helper_fills_missing_workbook_views_and_never_promotes_hidden_sheets(self):
        workbook = self.history()
        workbook.views = []
        new = workbook.create_sheet('New')
        move_new_first(workbook, new)
        self.assert_front(workbook, new)
        hidden = workbook.create_sheet('Internal')
        hidden.sheet_state = 'veryHidden'
        before = view_snapshot(workbook)
        with self.assertRaises(ValueError):
            move_new_first(workbook, hidden)
        self.assertEqual(view_snapshot(workbook), before)


if __name__ == '__main__':
    unittest.main(verbosity=2)
