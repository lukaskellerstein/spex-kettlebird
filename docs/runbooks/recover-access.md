# Runbook: you cannot sign in to the back office

## First try (30 seconds)
1. Open `/office/login/` and press *Forgot your password?*
2. Enter your email. You get an email with a link; open it and choose a new password.
   (Check the spam folder. The link works once.)

## Locked out after wrong attempts
After 5 wrong attempts the sign-in is refused for 15 minutes, even with the right password.
Wait 15 minutes and try again.

## The reset email does not arrive, or the other owner can sign in
The other owner can sign in and check your email address under *My account*.

## Nobody can sign in (last resort)
This sets a new password for an owner by running a command on the host.

1. Open a terminal in the project folder.
2. To add an owner with a new email: 
   `fly ssh console -C "python manage.py create_owner someone@example.com"` and enter a
   password twice.
3. To reset an existing owner's password: 
   `fly ssh console -C "python manage.py changepassword someone@example.com"`
4. Sign in with the new password and change it under *My account*.

## If you think someone else got in
1. Change both owners' passwords under *My account* (or with the command above).
2. In *Settings* nothing secret is stored, but check *All orders* for anything unexpected.
3. In the Stripe dashboard, roll the API keys and update them as described in
   [start.md](start.md) step 3.
