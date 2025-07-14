"use server";

import * as z from "zod";
import * as xlsx from "xlsx";
import pool from "@/lib/db";

const exportSchema = z.object({
  startDate: z.date(),
  endDate: z.date(),
});

// IMPORTANT: Replace this query with your actual SQL script.
// The query uses parameterized values ($1, $2) to prevent SQL injection.
const SQL_QUERY = `
  SELECT 
    'user-' || g.n AS user_id,
    'user' || g.n || '@example.com' AS email,
    'User ' || g.n AS name,
    $1::date + g.n * interval '1 day' as created_at
  FROM generate_series(0, (SELECT ($2::date - $1::date))) as g(n)
  WHERE ($1::date + g.n * interval '1 day')::date >= $1::date AND ($1::date + g.n * interval '1 day')::date <= $2::date;
`;

export async function handleExport(values: z.infer<typeof exportSchema>): Promise<{
    success: boolean;
    data?: string;
    error?: string;
}> {
  const validation = exportSchema.safeParse(values);

  if (!validation.success) {
    return { success: false, error: "Invalid input data." };
  }
  
  const { startDate, endDate } = validation.data;
  
  // To include the full end date in the query
  endDate.setHours(23, 59, 59, 999);
  
  const client = await pool.connect();

  try {
    const result = await client.query(SQL_QUERY, [startDate, endDate]);

    if (result.rows.length === 0) {
      return { success: false, error: "No data found for the selected date range." };
    }
    
    // Convert dates to a serializable format (YYYY-MM-DD HH:mm:ss)
    const formattedData = result.rows.map(row => ({
      ...row,
      created_at: new Date(row.created_at).toLocaleString('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).replace(',', ''),
    }));

    const worksheet = xlsx.utils.json_to_sheet(formattedData);
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, worksheet, "Data");

    const buffer = xlsx.write(workbook, { bookType: "xlsx", type: "buffer" });
    const base64Data = buffer.toString("base64");

    return { success: true, data: base64Data };
  } catch (error) {
    console.error("Database query or file generation failed:", error);
    return { success: false, error: "Failed to export data. Please check server logs." };
  } finally {
    client.release();
  }
}
