import unittest

from app.amazon_agent import mock_competitors


class MockProductLinkTests(unittest.TestCase):
    def test_mock_knife_products_link_to_amazon_search_not_fake_detail_pages(self):
        rows = mock_competitors("knife")

        self.assertTrue(rows)
        self.assertTrue(all("/s?k=" in item.product_url for item in rows))
        self.assertTrue(all("/dp/" not in item.product_url for item in rows))

    def test_mock_bottle_products_link_to_amazon_search_not_fake_detail_pages(self):
        rows = mock_competitors("insulated water bottle")

        self.assertTrue(rows)
        self.assertTrue(all("/s?k=" in item.product_url for item in rows))
        self.assertTrue(all("/dp/" not in item.product_url for item in rows))


if __name__ == "__main__":
    unittest.main()
