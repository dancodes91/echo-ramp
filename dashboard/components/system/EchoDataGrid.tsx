'use client';

import { Box } from '@mui/material';
import { DataGrid, GridToolbar, type DataGridProps, type GridValidRowModel } from '@mui/x-data-grid';

export function EchoDataGrid<T extends GridValidRowModel>(props: DataGridProps<T>) {
  return (
    <Box sx={{ width: '100%', overflowX: 'auto' }}>
      <DataGrid
        autoHeight
        disableRowSelectionOnClick
        pageSizeOptions={[10, 25, 50]}
        initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
        slots={{ toolbar: GridToolbar }}
        slotProps={{
          toolbar: {
            showQuickFilter: true,
            csvOptions: { fileName: 'echo-activity' },
            printOptions: { disableToolbarButton: true },
          },
        }}
        sx={{
          border: 'none',
          '& .MuiDataGrid-cell': { fontSize: '0.85rem' },
          '& .MuiDataGrid-columnHeaderTitle': { fontWeight: 700 },
          minWidth: 640,
        }}
        {...props}
      />
    </Box>
  );
}
