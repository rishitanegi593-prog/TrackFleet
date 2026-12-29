# reset_password.py — change the password of admin or any other user
import sys
from getpass import getpass
from flask import Flask
from werkzeug.security import generate_password_hash
from config import Config
from database import db, User

app = Flask(__name__)
app.config.from_object(Config)
db.init_app(app)

email = (sys.argv[1] if len(sys.argv) > 1 else "admin@dms.com").strip().lower()

with app.app_context():
    user = User.query.filter_by(email=email).first()
    if not user:
        print("No user found with this email:", email)
        print("Existing emails:", [u.email for u in User.query.all()])
        sys.exit(1)

    pw = getpass("New password (minimum 8 characters): ")
    if len(pw) < 8:
        sys.exit("Password is too short.")
    if pw != getpass("Re-enter the same password: "):
        sys.exit("The two passwords do not match.")

    user.password = generate_password_hash(pw)
    db.session.commit()
    print("Password changed for:", email)