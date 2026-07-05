import unittest

from app.amazon_agent import firecrawl_record_to_competitor


class FirecrawlCollectTests(unittest.TestCase):
    def test_firecrawl_record_maps_amazon_result_to_competitor(self):
        record = {
            "url": "https://www.amazon.com/dp/B012345678",
            "title": "Kitchen Knife Set Stainless Steel",
            "description": "$24.99 rating 4.5 1,234 reviews",
            "markdown": "Kitchen Knife Set\\n$24.99\\n4.5 out of 5 stars\\n1,234 ratings",
        }

        item = firecrawl_record_to_competitor(record, 1, "knife")

        self.assertEqual(item.asin, "B012345678")
        self.assertEqual(item.price, 24.99)
        self.assertEqual(item.rating, 4.5)
        self.assertEqual(item.review_count, 1234)
        self.assertIn("firecrawl", item.source)

    def test_firecrawl_record_extracts_product_image_from_metadata(self):
        record = {
            "url": "https://www.amazon.com/dp/B012345678",
            "title": "Kitchen Knife Set Stainless Steel",
            "metadata": {
                "openGraph": {
                    "image": "https://m.media-amazon.com/images/I/test-image.jpg",
                }
            },
        }

        item = firecrawl_record_to_competitor(record, 1, "knife")

        self.assertEqual(item.image_url, "https://m.media-amazon.com/images/I/test-image.jpg")

    def test_firecrawl_record_extracts_product_image_from_markdown(self):
        record = {
            "url": "https://www.amazon.com/dp/B012345678",
            "title": "Kitchen Knife Set Stainless Steel",
            "markdown": "![Kitchen Knife](https://m.media-amazon.com/images/I/knife.webp)",
        }

        item = firecrawl_record_to_competitor(record, 1, "knife")

        self.assertEqual(item.image_url, "https://m.media-amazon.com/images/I/knife.webp")

    def test_firecrawl_record_ignores_amazon_tracking_pixel_as_image(self):
        record = {
            "url": "https://www.amazon.com/dp/B012345678",
            "title": "Kitchen Knife Set Stainless Steel",
            "metadata": {
                "image": "https://fls-na.amazon.com/1/batch/1/OP/ATVPDKIKX0DER:test",
            },
            "markdown": "![tracking](https://fls-na.amazon.com/1/batch/1/OP/ATVPDKIKX0DER:test)",
        }

        item = firecrawl_record_to_competitor(record, 1, "knife")

        self.assertEqual(item.image_url, "")

    def test_firecrawl_record_ignores_amazon_navigation_sprite(self):
        record = {
            "url": "https://www.amazon.com/dp/B012345678",
            "title": "Kitchen Knife Set Stainless Steel",
            "markdown": "![sprite](https://m.media-amazon.com/images/G/01/gno/sprites/nav-sprite-global.png)",
        }

        item = firecrawl_record_to_competitor(record, 1, "knife")

        self.assertEqual(item.image_url, "")


if __name__ == "__main__":
    unittest.main()
