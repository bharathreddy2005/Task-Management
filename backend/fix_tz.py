import asyncio
import asyncpg

async def main():
    conn = await asyncpg.connect(user='postgres', password='Mani@2005', host='localhost', port=5432, database='iryax_chat')
    
    # Change the timestamp column to TIMESTAMP WITH TIME ZONE
    await conn.execute("ALTER TABLE messages ALTER COLUMN timestamp TYPE timestamp with time zone USING timestamp AT TIME ZONE 'UTC';")
    
    print("Successfully altered messages table to use timezone-aware timestamps.")
    await conn.close()

asyncio.run(main())
