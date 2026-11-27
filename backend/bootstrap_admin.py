"""Create the first administrator from a trusted local terminal, never from public registration."""
import argparse
import asyncio
import getpass
from sqlalchemy import select
from database import AsyncSessionLocal, engine
from auth import get_password_hash
import models


async def create(args, password):
    async with AsyncSessionLocal() as db:
        if (await db.execute(select(models.Employee.id).where(models.Employee.role == models.EmployeeRole.admin))).first():
            raise SystemExit('An administrator already exists. Use the authenticated employee API to manage accounts.')
        db.add(models.Employee(username=args.username, full_name=args.name, email=args.email,
            hashed_password=get_password_hash(password), role=models.EmployeeRole.admin))
        await db.commit()
    await engine.dispose()
    print('Administrator created.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--username', required=True)
    parser.add_argument('--name', required=True)
    parser.add_argument('--email', required=True)
    args = parser.parse_args()
    password = getpass.getpass('Administrator password: ')
    if len(password) < 12:
        raise SystemExit('Use a password with at least 12 characters.')
    if password != getpass.getpass('Confirm password: '):
        raise SystemExit('Passwords do not match.')
    asyncio.run(create(args, password))
