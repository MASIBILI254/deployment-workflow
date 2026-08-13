import { supabase } from '../config/supabase.js';
import { sendSMS } from './africaTalkingService.js';

const priorityRank = {
    VVIP: 3,
    VIP: 2,
    standard: 1
};

export const notifyNextThreeCustomers = async (branchId) => {
    try {
        if (!branchId) {
            return {
                success: false,
                error: 'branchId is required'
            };
        }

        // Get all waiting tickets
        const { data: tickets, error } = await supabase
            .from('tickets')
            .select(`
                id,
                ticket_number,
                customer_name,
                priority,
                position,
                status,
                users(phone_number)
            `)
            .eq('branch_id', branchId)
            .eq('status', 'waiting');

        if (error) {
            console.error(
                'Failed to fetch queue for notifications:',
                error
            );

            return {
                success: false,
                error: error.message
            };
        }

        if (!tickets || tickets.length === 0) {
            return {
                success: true,
                notified: 0,
                message: 'No waiting customers'
            };
        }

        // Sort using the same logic as the Go engine
        const sortedTickets = [...tickets].sort((a, b) => {
            const rankA = priorityRank[a.priority] || 0;
            const rankB = priorityRank[b.priority] || 0;

            if (rankA !== rankB) {
                return rankB - rankA;
            }

            return a.position - b.position;
        });

        // Only notify the next 3
        const nextThree = sortedTickets.slice(0, 3);

        const results = [];

        for (let index = 0; index < nextThree.length; index++) {
            const ticket = nextThree[index];
            console.log(
                ticket
            );

            if (!ticket.users || !ticket.users.phone_number) {
                results.push({
                    ticketId: ticket.id,
                    success: false,
                    error: 'Customer phone number missing'
                });

                continue;
            }

            const queuePosition = index + 1;

            const message =
                `QATALYST: Hello ${ticket.customer_name || 'Customer'}, ` +
                `you are approaching your turn. ` +
                `Your queue position is ${queuePosition}. ` +
                `Ticket: ${ticket.ticket_number}. ` +
                `Please remain available.`;

            const smsResult = await sendSMS({
                to: ticket.users.phone_number,
                message
            });

            results.push({
                ticketId: ticket.id,
                ticketNumber: ticket.ticket_number,
                phone: ticket.users.phone_number,
                queuePosition,
                ...smsResult
            });
        }

        return {
            success: true,
            notified: results.filter(r => r.success).length,
            results
        };

    } catch (error) {
        console.error(
            'Queue notification error:',
            error
        );

        return {
            success: false,
            error: error.message
        };
    }
};