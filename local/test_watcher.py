"""Offline checks for the original Amazon.fr command line."""
import contextlib
import io
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import scrape

class WatcherTests(unittest.TestCase):
    def test_english_help(self):
        stream = io.StringIO()
        with patch.object(sys, "argv", ["scrape.py", "--help"]), contextlib.redirect_stdout(stream), self.assertRaises(SystemExit) as result:
            scrape.parse_args()
        self.assertEqual(result.exception.code, 0)
        self.assertIn("Buy Box", stream.getvalue())
        self.assertIn("--seller-details", stream.getvalue())

    def test_asin_order_and_file(self):
        source = Path(__file__).with_name("asins.example.txt")
        with patch.object(sys, "argv", ["scrape.py", "b0yyyyyyyy", "--file", str(source)]):
            self.assertEqual(scrape.load_asins(scrape.parse_args()), ["B0YYYYYYYY", "B0XXXXXXXX"])

    def test_fulfillment(self):
        for seller, shipper, prefix in [("Amazon.fr","Amazon","AMZ"), ("Shop","Amazon","FBA"), ("Shop","Shop","FBM"), (None,None,"unknown")]:
            self.assertTrue(scrape.classify_fulfillment(seller, shipper).startswith(prefix))

    def test_legacy_export_columns(self):
        for field in ["run_started_at", "rank", "asin", "seller_id", "seller_url", "business_name", "email", "phone"]:
            self.assertIn(field, scrape.FIELDS)
