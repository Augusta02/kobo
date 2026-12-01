from app.core.firebase import init_firebase
from firebase_admin import auth

init_firebase()

email = "test2@kobo.dev"
new_password = "TestPass123!"   # pick whatever you want, 6+ chars

user = auth.get_user_by_email(email)
auth.update_user(user.uid, password=new_password)
print(f"Password for {email} is now: {new_password}")