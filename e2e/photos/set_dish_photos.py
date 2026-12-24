"""Give dishes a photo: each file becomes a public File attached to its Item and the Item's picture.

Inside the bench container, from sites/:
    ../env/bin/python /path/set_dish_photos.py <site> <folder with manifest.json and the .jpg files> [--dry-run]

manifest.json: [{"item": "<item code>", "file": "<name>.jpg", ...}, ...]
A dish that already has a picture is left alone; running it twice changes nothing.
"""

import json
import os
import sys

import frappe


def main(site, folder, dry_run=False):
	frappe.init(site, sites_path=".")
	frappe.connect()
	try:
		frappe.set_user("Administrator")
		rows = json.load(open(os.path.join(folder, "manifest.json")))
		done, kept, missing = [], [], []
		for row in rows:
			item = row["item"]
			if not frappe.db.exists("Item", item):
				missing.append(item)
				continue
			if frappe.db.get_value("Item", item, "image"):
				kept.append(item)
				continue
			path = os.path.join(folder, row["file"])
			if dry_run:
				done.append(item)
				continue
			with open(path, "rb") as f:
				content = f.read()
			file = frappe.get_doc(
				{
					"doctype": "File",
					"file_name": row["file"],
					"attached_to_doctype": "Item",
					"attached_to_name": item,
					"attached_to_field": "image",
					"is_private": 0,
					"content": content,
				}
			).insert(ignore_permissions=True)
			frappe.db.set_value("Item", item, "image", file.file_url)
			frappe.db.commit()
			done.append(item)
		frappe.clear_cache()
		print(f"{'would set' if dry_run else 'set'} {len(done)}, already had a photo {len(kept)}, not on this site {len(missing)}")
		if missing:
			print("not on this site:", ", ".join(missing))
	finally:
		frappe.destroy()


if __name__ == "__main__":
	args = [a for a in sys.argv[1:] if a != "--dry-run"]
	main(args[0], args[1], dry_run="--dry-run" in sys.argv)
