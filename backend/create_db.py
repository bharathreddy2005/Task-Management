import asyncio
import asyncpg

async def main():
    try:
        conn = await asyncpg.connect(user='postgres', password='Mani@2005', host='localhost', port=5432, database='postgres')
        await conn.execute('CREATE DATABASE iryax_chat')
        await conn.close()
        print("Database 'iryax_chat' created successfully.")
    except asyncpg.exceptions.DuplicateDatabaseError:
        print("Database 'iryax_chat' already exists.")
    except Exception as e:
        print(f"Error creating database: {e}")

asyncio.run(main())
